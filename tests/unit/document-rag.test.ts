import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "apps/web/.env"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
  process.env.DISABLE_BG_JOB_WORKER = "1";
}

loadEnvFallback();

describe("NEXUS AI Document Intelligence, Background Jobs & Hybrid RAG", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgA = "";
  let orgB = "";
  let tokenA = "";
  let tokenB = "";
  let createdDocId = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const oA = await prisma.organization.create({
      data: { name: `RAG Org A ${suffix}`, slug: `rag-org-a-${suffix}` },
    });
    const oB = await prisma.organization.create({
      data: { name: `RAG Org B ${suffix}`, slug: `rag-org-b-${suffix}` },
    });
    orgA = oA.id;
    orgB = oB.id;

    const uA = await prisma.user.create({
      data: { email: `rag-a-${suffix}@nexus.test`, name: "RAG User A", role: "MEMBER", organizationId: orgA },
    });
    const uB = await prisma.user.create({
      data: { email: `rag-b-${suffix}@nexus.test`, name: "RAG User B", role: "MEMBER", organizationId: orgB },
    });

    tokenA = await signToken({ sub: uA.id, email: uA.email, name: uA.name, role: "MEMBER", orgId: orgA });
    tokenB = await signToken({ sub: uB.id, email: uB.email, name: uB.name, role: "MEMBER", orgId: orgB });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    for (const orgId of [orgA, orgB]) {
      if (!orgId) continue;
      await prisma.knowledgeChunk.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.knowledgeDocument.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.aiProcessingJob.deleteMany({ where: { file: { organizationId: orgId } } }).catch(() => undefined);
      await prisma.storageFile.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
      const uploadDir = path.resolve(process.cwd(), "apps/web/uploads", orgId);
      const cwdUploadDir = path.resolve(process.cwd(), "uploads", orgId);
      fs.rmSync(uploadDir, { recursive: true, force: true });
      fs.rmSync(cwdUploadDir, { recursive: true, force: true });
    }
  });

  it("blocks malware & unsupported executables while validating allowed formats", async () => {
    const { POST } = await import("../../apps/web/app/api/knowledge/route");

    const exeFd = new FormData();
    exeFd.append("file", new File([Buffer.from("MZ\x90\x00fake-exe")], "payload.exe", { type: "application/octet-stream" }));
    const exeRes = await POST(
      new NextRequest("http://localhost:3000/api/knowledge", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}` },
        body: exeFd,
      }),
    );
    assert.equal(exeRes.status, 400);

    const eicarFd = new FormData();
    eicarFd.append(
      "file",
      new File(
        [Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*")],
        "eicar.txt",
        { type: "text/plain" },
      ),
    );
    const eicarRes = await POST(
      new NextRequest("http://localhost:3000/api/knowledge", {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}` },
        body: eicarFd,
      }),
    );
    assert.equal(eicarRes.status, 400);
  });

  it("ingests documents into PostgreSQL + Qdrant, retries failed jobs, answers with citations, and deletes vectors cleanly", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { POST: uploadDoc, GET: listDocs } = await import("../../apps/web/app/api/knowledge/route");
    const { POST: searchDocs } = await import("../../apps/web/app/api/knowledge/search/route");
    const { POST: askQa } = await import("../../apps/web/app/api/knowledge/qa/route");
    const { DELETE: deleteDoc, GET: getDocDetail } = await import("../../apps/web/app/api/knowledge/[id]/route");
    const { POST: retryDoc } = await import("../../apps/web/app/api/knowledge/[id]/retry/route");

    const qdrantActions: Array<{ url: string; body: string }> = [];
    let failQdrantIndex = false;

    const origFetch = globalThis.fetch;
    const fetchMock = mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const bodyStr = typeof init?.body === "string" ? init.body : "";

      if (url.includes("/api/v1/vector-search/index")) {
        qdrantActions.push({ url, body: bodyStr });
        if (failQdrantIndex) {
          return new Response(JSON.stringify({ detail: "Temporary Qdrant outage" }), { status: 503 });
        }
        const parsed = JSON.parse(bodyStr) as { ids?: string[] };
        return new Response(
          JSON.stringify({
            collection: `nexus_docs_${orgA}`,
            indexed: parsed.ids?.length ?? 1,
            failed: 0,
            ids: parsed.ids ?? [],
            model_used: "text-embedding-004",
            provider_used: "gemini",
            dimensions: 768,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.includes("/api/v1/vector-search/hybrid-search")) {
        qdrantActions.push({ url, body: bodyStr });
        const dbChunk = await prisma.knowledgeChunk.findFirst({
          where: { documentId: createdDocId, organizationId: orgA },
        });
        return new Response(
          JSON.stringify({
            reranked: true,
            hits: dbChunk
              ? [
                  {
                    id: dbChunk.vectorId,
                    score: 0.92,
                    text: dbChunk.text,
                    metadata: {
                      organizationId: orgA,
                      documentId: createdDocId,
                      title: "nexus-rag-spec.md",
                      chunkIndex: dbChunk.chunkIndex,
                      semantic_score: 0.94,
                      bm25_score: 0.88,
                      rerank_score: 0.95,
                    },
                  },
                ]
              : [],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      if (url.includes("/api/v1/vector-search/delete")) {
        qdrantActions.push({ url, body: bodyStr });
        return new Response(JSON.stringify({ deleted: 1, status: "deleted" }), { status: 200 });
      }

      if (url.includes("generativelanguage.googleapis.com") && url.includes(":generateContent")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: "Qdrant stores dense 768-dimension Gemini embeddings scoped by organizationId [1]." }],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 15, totalTokenCount: 40 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return origFetch(input, init);
    });

    const envKeys = ["GOOGLE_AI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "XAI_API_KEY", "DEEPSEEK_API_KEY", "AI_PRIMARY_PROVIDER"];
    const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
    process.env.GOOGLE_AI_API_KEY = "AIzaSy-test-rag-key-for-mock";
    process.env.OPENAI_API_KEY = "";
    process.env.ANTHROPIC_API_KEY = "";
    process.env.XAI_API_KEY = "";
    process.env.DEEPSEEK_API_KEY = "";
    process.env.AI_PRIMARY_PROVIDER = "gemini";

    try {
      // 1. Upload & synchronously execute background pipeline
      const fd = new FormData();
      fd.append(
        "file",
        new File(
          [
            Buffer.from(
              "# NEXUS RAG Specification\n\nQdrant stores dense 768-dimension Gemini embeddings scoped strictly by organizationId metadata filters.",
            ),
          ],
          "nexus-rag-spec.md",
          { type: "text/markdown" },
        ),
      );
      const upRes = await uploadDoc(
        new NextRequest("http://localhost:3000/api/knowledge?processNow=true", {
          method: "POST",
          headers: { authorization: `Bearer ${tokenA}` },
          body: fd,
        }),
      );
      assert.equal(upRes.status, 201);
      const upJson = (await upRes.json()) as { data: { id: string; status: string; chunkCount: number } };
      createdDocId = upJson.data.id;
      assert.equal(upJson.data.status, "INDEXED");
      assert.ok(upJson.data.chunkCount >= 1);
      assert.ok(qdrantActions.some((a) => a.url.includes("/vector-search/index")));

      // 2. Verify organization isolation
      const orgBList = await listDocs(
        new NextRequest("http://localhost:3000/api/knowledge", { headers: { authorization: `Bearer ${tokenB}` } }),
      );
      const orgBData = (await orgBList.json()) as { data: Array<{ id: string }> };
      assert.equal(orgBData.data.some((d) => d.id === createdDocId), false);

      // 3. Hybrid + reranked search
      const searchRes = await searchDocs(
        new NextRequest("http://localhost:3000/api/knowledge/search", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ query: "Gemini 768 Qdrant organizationId", mode: "hybrid", rerank: true }),
        }),
      );
      assert.equal(searchRes.status, 200);
      const searchPayload = (await searchRes.json()) as { hits: Array<{ documentId: string; semanticScore: number }>; reranked: boolean };
      assert.equal(searchPayload.reranked, true);
      assert.equal(searchPayload.hits[0]?.documentId, createdDocId);

      // 4. Grounded Q&A with verified citation + non-fabrication on unrelated query
      const qaRes = await askQa(
        new NextRequest("http://localhost:3000/api/knowledge/qa", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ query: "How does Qdrant scope embeddings?", mode: "hybrid" }),
        }),
      );
      assert.equal(qaRes.status, 200, `Unexpected QA status: ${await qaRes.clone().text()}`);
      const qaJson = (await qaRes.json()) as { data: { grounded: boolean; citations: Array<{ documentId: string }> } };
      assert.equal(qaJson.data.grounded, true);
      assert.equal(qaJson.data.citations[0]?.documentId, createdDocId);

      const unrelatedQa = await askQa(
        new NextRequest("http://localhost:3000/api/knowledge/qa", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ query: "ancient Roman aqueduct mortar recipe", mode: "keyword" }),
        }),
      );
      const unrelatedJson = (await unrelatedQa.json()) as { data: { grounded: boolean; citations: unknown[] } };
      assert.equal(unrelatedJson.data.grounded, false);
      assert.equal(unrelatedJson.data.citations.length, 0);

      // 5. Simulate EMBED job failure & recovery via /retry
      const docDetail = await prisma.knowledgeDocument.findUnique({ where: { id: createdDocId } });
      if (docDetail?.storageFileId) {
        await prisma.aiProcessingJob.updateMany({
          where: { fileId: docDetail.storageFileId, jobType: "EMBED" },
          data: { status: "FAILED", attempts: 3, errorMessage: "Simulated timeout" },
        });
      }
      failQdrantIndex = false;
      const retryRes = await retryDoc(
        new NextRequest(`http://localhost:3000/api/knowledge/${createdDocId}/retry`, {
          method: "POST",
          headers: { authorization: `Bearer ${tokenA}` },
        }),
        { params: Promise.resolve({ id: createdDocId }) },
      );
      assert.equal(retryRes.status, 200);

      // 6. Document deletion removes DB chunks, StorageFile, and calls Qdrant vector delete
      const delRes = await deleteDoc(
        new NextRequest(`http://localhost:3000/api/knowledge/${createdDocId}`, {
          method: "DELETE",
          headers: { authorization: `Bearer ${tokenA}` },
        }),
        { params: Promise.resolve({ id: createdDocId }) },
      );
      assert.equal(delRes.status, 200);
      assert.ok(qdrantActions.some((a) => a.url.includes("/vector-search/delete")));

      const afterGet = await getDocDetail(
        new NextRequest(`http://localhost:3000/api/knowledge/${createdDocId}`, {
          headers: { authorization: `Bearer ${tokenA}` },
        }),
        { params: Promise.resolve({ id: createdDocId }) },
      );
      assert.equal(afterGet.status, 404);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fetchMock.mock.restore();
    }
  });
});
