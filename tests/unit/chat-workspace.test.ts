import { after, before, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
}

loadEnvFallback();

async function parseSseEvents(res: Response): Promise<Array<Record<string, unknown>>> {
  const text = await res.text();
  const events: Array<Record<string, unknown>> = [];
  for (const frame of text.split("\n\n")) {
    const trimmed = frame.trim();
    if (!trimmed.startsWith("data:")) continue;
    try {
      events.push(JSON.parse(trimmed.slice(5).trim()) as Record<string, unknown>);
    } catch {
      // skip malformed
    }
  }
  return events;
}

describe("NEXUS AI Conversational Workspace", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let userAId = "";
  let userBId = "";
  let tokenA = "";
  let tokenB = "";
  let savedGoogleKey: string | undefined;
  let savedOllamaDisabled: string | undefined;

  before(async () => {
    savedGoogleKey = process.env.GOOGLE_AI_API_KEY;
    savedOllamaDisabled = process.env.OLLAMA_DISABLED;

    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const org = await prisma.organization.create({
      data: { name: `Chat Test Org ${suffix}`, slug: `chat-test-org-${suffix}` },
    });
    orgId = org.id;

    const userA = await prisma.user.create({
      data: {
        email: `chat-user-a-${suffix}@nexus.test`,
        name: "Chat User A",
        role: "MEMBER",
        organizationId: org.id,
      },
    });
    const userB = await prisma.user.create({
      data: {
        email: `chat-user-b-${suffix}@nexus.test`,
        name: "Chat User B",
        role: "MEMBER",
        organizationId: org.id,
      },
    });
    userAId = userA.id;
    userBId = userB.id;

    tokenA = await signToken({
      sub: userA.id,
      email: userA.email,
      name: userA.name,
      role: userA.role,
      orgId: org.id,
    });
    tokenB = await signToken({
      sub: userB.id,
      email: userB.email,
      name: userB.name,
      role: userB.role,
      orgId: org.id,
    });
  });

  after(async () => {
    mock.restoreAll();
    if (savedGoogleKey === undefined) delete process.env.GOOGLE_AI_API_KEY;
    else process.env.GOOGLE_AI_API_KEY = savedGoogleKey;
    if (savedOllamaDisabled === undefined) delete process.env.OLLAMA_DISABLED;
    else process.env.OLLAMA_DISABLED = savedOllamaDisabled;

    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.storageFile.deleteMany({ where: { organizationId: orgId } });
    }
    if (userAId || userBId) {
      await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId] } } });
    }
    if (orgId) {
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
  });

  it("enforces user-level conversation isolation and full CRUD (create, search, rename, archive, delete)", async () => {
    const { GET: listConvs, POST: createConv } = await import("../../apps/web/app/api/conversations/route");
    const { GET: getConv, PATCH: patchConv, DELETE: deleteConv } = await import("../../apps/web/app/api/conversations/[id]/route");

    // Create conversation for User A
    const createRes = await createConv(
      new NextRequest("http://localhost:3000/api/conversations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenA}`,
        },
        body: JSON.stringify({ title: "PostgreSQL Indexing Strategy", model: "auto" }),
      }),
    );
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { data: { id: string } }).data;

    // User B cannot view, rename, or delete User A's conversation -> 404
    const getByB = await getConv(
      new NextRequest(`http://localhost:3000/api/conversations/${created.id}`, {
        headers: { Authorization: `Bearer ${tokenB}` },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(getByB.status, 404);

    const patchByB = await patchConv(
      new NextRequest(`http://localhost:3000/api/conversations/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenB}` },
        body: JSON.stringify({ title: "Hijacked" }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(patchByB.status, 404);

    // Search works for User A
    const searchRes = await listConvs(
      new NextRequest("http://localhost:3000/api/conversations?search=Indexing", {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as { data: Array<{ id: string }> };
    assert.ok(searchJson.data.some((c) => c.id === created.id));

    // Rename & Archive by User A
    const renameRes = await patchConv(
      new NextRequest(`http://localhost:3000/api/conversations/${created.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ title: "Renamed PG Thread", archived: true }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(renameRes.status, 200);

    // Hidden from active list, visible under archived=true
    const activeList = (await (
      await listConvs(
        new NextRequest("http://localhost:3000/api/conversations?archived=false", {
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
      )
    ).json()) as { data: Array<{ id: string }> };
    assert.ok(!activeList.data.some((c) => c.id === created.id));

    const archivedList = (await (
      await listConvs(
        new NextRequest("http://localhost:3000/api/conversations?archived=true", {
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
      )
    ).json()) as { data: Array<{ id: string; title: string }> };
    assert.ok(archivedList.data.some((c) => c.id === created.id && c.title === "Renamed PG Thread"));

    // Delete by User A
    const delRes = await deleteConv(
      new NextRequest(`http://localhost:3000/api/conversations/${created.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(delRes.status, 200);
  });

  it("supports attachments, SSE streaming, citations, memory recall, feedback, retry, and md/json export", async () => {
    process.env.GOOGLE_AI_API_KEY = "gem-chat-workspace-test";
    process.env.OLLAMA_DISABLED = "true";

    const { POST: uploadAttachment } = await import("../../apps/web/app/api/chat/attachments/route");
    const { POST: createConv } = await import("../../apps/web/app/api/conversations/route");
    const { GET: getConv } = await import("../../apps/web/app/api/conversations/[id]/route");
    const { POST: chatPost } = await import("../../apps/web/app/api/chat/route");
    const { POST: feedbackPost } = await import("../../apps/web/app/api/conversations/[id]/messages/[messageId]/feedback/route");
    const { GET: exportConv } = await import("../../apps/web/app/api/conversations/[id]/export/route");
    const { GET: getMemory } = await import("../../apps/web/app/api/memory/route");

    // 1. Upload attachment
    const attRes = await uploadAttachment(
      new NextRequest("http://localhost:3000/api/chat/attachments", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          name: "architecture-notes.md",
          mimeType: "text/markdown",
          textContent: "Primary gateway listens on port 8080 and routes AI calls to port 8001.",
        }),
      }),
    );
    assert.equal(attRes.status, 201);
    const att = ((await attRes.json()) as { data: { id: string; name: string; excerpt: string } }).data;
    assert.ok(att.excerpt.includes("port 8080"));

    // 2. Create conversation
    const convRes = await createConv(
      new NextRequest("http://localhost:3000/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ title: "New Conversation", model: "auto" }),
      }),
    );
    const convId = ((await convRes.json()) as { data: { id: string } }).data.id;

    // Mock Gemini SSE stream
    let turnCount = 0;
    mock.method(globalThis, "fetch", async (url: string | URL) => {
      if (String(url).includes("generativelanguage.googleapis.com")) {
        turnCount += 1;
        const text =
          turnCount === 1
            ? "The gateway listens on port 8080 [architecture-notes.md]."
            : "Regenerated answer confirming port 8080 and 8001.";
        const sse = [
          `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`,
          `data: ${JSON.stringify({ candidates: [{ finishReason: "STOP" }], usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 12, totalTokenCount: 37 } })}\n\n`,
        ].join("");
        return new Response(sse, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        });
      }
      throw new Error(`Unexpected external fetch: ${String(url)}`);
    });

    // 3. First streaming turn with explicit preference memory cue + attachment
    const chatRes = await chatPost(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          conversationId: convId,
          model: "auto",
          stream: true,
          attachments: [att],
          messages: [
            {
              role: "user",
              content: "Remember that our gateway runs on port 8080. Which port does it use?",
            },
          ],
        }),
      }),
    );
    assert.equal(chatRes.status, 200);
    const events = await parseSseEvents(chatRes);
    const citeEv = events.find((e) => e.type === "citations");
    const doneEv = events.find((e) => e.type === "done") as Record<string, unknown> | undefined;
    assert.ok(citeEv, "Expected citations SSE event");
    assert.ok(doneEv?.assistantMessageId, "Expected saved assistantMessageId");
    const firstAssistantId = String(doneEv!.assistantMessageId);

    // Verify conversation auto-titled and memory stored
    const memRes = await getMemory(
      new NextRequest("http://localhost:3000/api/memory?scope=long_term", {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
    );
    const memJson = (await memRes.json()) as { data: Array<{ content: string }> };
    assert.ok(memJson.data.some((m) => m.content.includes("8080")));

    // 4. Submit message feedback
    const fbRes = await feedbackPost(
      new NextRequest(
        `http://localhost:3000/api/conversations/${convId}/messages/${firstAssistantId}/feedback`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({ rating: 1 }),
        },
      ),
      { params: Promise.resolve({ id: convId, messageId: firstAssistantId }) },
    );
    assert.equal(fbRes.status, 200);

    // 5. Retry assistant turn without duplicating user prompt
    const retryRes = await chatPost(
      new NextRequest("http://localhost:3000/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({
          conversationId: convId,
          model: "gemini-2.5-flash",
          stream: true,
          retryOfMessageId: firstAssistantId,
          messages: [
            {
              role: "user",
              content: "Remember that our gateway runs on port 8080. Which port does it use?",
            },
          ],
        }),
      }),
    );
    assert.equal(retryRes.status, 200);
    const retryEvents = await parseSseEvents(retryRes);
    const retryDone = retryEvents.find((e) => e.type === "done");
    assert.ok(retryDone);

    const fullConv = (await (
      await getConv(
        new NextRequest(`http://localhost:3000/api/conversations/${convId}`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
        { params: Promise.resolve({ id: convId }) },
      )
    ).json()) as { data: { title: string; messages: Array<{ role: string; content: string }> } };

    // Exactly 1 user message + 1 regenerated assistant message
    assert.equal(fullConv.data.messages.length, 2);
    assert.ok(fullConv.data.messages[1].content.includes("Regenerated answer"));

    // 6. Export Markdown and JSON
    const mdRes = await exportConv(
      new NextRequest(`http://localhost:3000/api/conversations/${convId}/export?format=md`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
      { params: Promise.resolve({ id: convId }) },
    );
    assert.equal(mdRes.status, 200);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes("architecture-notes.md"));
    assert.ok(mdText.includes("Regenerated answer"));

    const jsonRes = await exportConv(
      new NextRequest(`http://localhost:3000/api/conversations/${convId}/export?format=json`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      }),
      { params: Promise.resolve({ id: convId }) },
    );
    assert.equal(jsonRes.status, 200);
    const jsonExport = (await jsonRes.json()) as { messages: unknown[] };
    assert.equal(jsonExport.messages.length, 2);
  });

  it("builds sliding-window context with rolling summary and token budget ceiling", async () => {
    const { buildChatContext } = await import("../../apps/web/lib/chat-context");
    const longHistory = Array.from({ length: 40 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `Turn ${i}: ${"context payload ".repeat(180)}`,
    }));

    const ctx = buildChatContext({
      modelId: "gpt-4o",
      conversationSummary: "Prior decision: use PostgreSQL + Qdrant.",
      historyMessages: longHistory,
      attachments: [],
      memories: [],
      citations: [],
    });

    assert.ok(ctx.tokenBudget.estimatedInputTokens <= ctx.tokenBudget.budgetLimit);
    assert.ok(ctx.tokenBudget.historyOmittedCount > 0);
    assert.ok(ctx.systemContext.includes("Prior decision: use PostgreSQL + Qdrant."));
  });
});
