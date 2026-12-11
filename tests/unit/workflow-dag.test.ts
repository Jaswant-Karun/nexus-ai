import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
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
}

loadEnvFallback();

function authHeaders(token: string) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

describe("NEXUS AI Server-Side DAG Workflow Automation Engine", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let userId = "";
  let memberToken = "";
  let webhookMode: "flaky" | "fail" | "slow" | "ok" = "ok";
  let webhookHits = 0;
  let mockServer: http.Server | null = null;
  let mockBaseUrl = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    // Local test webhook endpoint used for testing retries, timeouts, fallbacks, and live cancel
    mockServer = http.createServer((req, res) => {
      webhookHits += 1;
      if (req.url?.includes("/flaky")) {
        if (webhookMode === "flaky" && webhookHits < 3) {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Transient upstream failure" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, attempt: webhookHits }));
        return;
      }

      if (req.url?.includes("/slow")) {
        const delayMs = webhookMode === "slow" ? 1200 : 10;
        const timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, delayed: delayMs }));
          }
        }, delayMs);
        req.on("close", () => clearTimeout(timer));
        return;
      }

      if (req.url?.includes("/always-fail")) {
        if (webhookMode === "fail") {
          res.writeHead(502, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Bad Gateway" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, recovered: true }));
        return;
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => {
      mockServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = mockServer.address();
    assert.ok(addr && typeof addr === "object");
    // Using 127.0.0.1 only for unit test — Note: validateExternalUrl rejects private IPs by default unless bypassed;
    // Wait: let's check if validateExternalUrl blocks 127.0.0.1! If so, we can mock fetch for webhook/LLM cleanly instead.
    mockBaseUrl = `http://127.0.0.1:${addr.port}`;

    const org = await prisma.organization.create({
      data: { name: `Workflow DAG Org ${suffix}`, slug: `wf-dag-org-${suffix}` },
    });
    orgId = org.id;

    const user = await prisma.user.create({
      data: {
        email: `wf-user-${suffix}@nexus.test`,
        name: "Workflow Operator",
        role: "MEMBER",
        organizationId: orgId,
      },
    });
    userId = user.id;

    await prisma.knowledgeDocument.create({
      data: {
        title: `Irrigation Guide ${suffix}`,
        mimeType: "text/plain",
        sizeBytes: 180,
        status: "INDEXED",
        extractedText:
          "Low-cost drip irrigation with ESP32 soil moisture sensors reduces farmer water usage by 45 percent.",
        chunkCount: 1,
        organizationId: orgId,
        chunks: {
          create: {
            vectorId: `vec-${suffix}-0`,
            organizationId: orgId,
            chunkIndex: 0,
            text:
              "Low-cost drip irrigation with ESP32 soil moisture sensors reduces farmer water usage by 45 percent.",
            tokenCount: 18,
          },
        },
      },
    });

    memberToken = await signToken({
      sub: userId,
      email: user.email,
      name: user.name,
      role: "MEMBER",
      orgId,
    });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (mockServer) {
      await new Promise<void>((resolve) => mockServer!.close(() => resolve()));
    }
    if (orgId) {
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
    }
  });

  it("enforces authentication on workflow APIs and validates DAG cycles & versioning", async () => {
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const wfIdRoute = await import("../../apps/web/app/api/workflows/[id]/route");
    const restoreRoute = await import(
      "../../apps/web/app/api/workflows/[id]/versions/[version]/restore/route"
    );
    const validateRoute = await import("../../apps/web/app/api/workflows/validate/route");

    const unauthRes = await wfRoute.GET(new NextRequest("http://localhost/api/workflows"));
    assert.equal(unauthRes.status, 401);

    // Reject cycle
    const cycleRes = await validateRoute.POST(
      new NextRequest("http://localhost/api/workflows/validate", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          nodes: [
            { id: "a", kind: "trigger", label: "A", config: {}, position: { x: 0, y: 0 } },
            { id: "b", kind: "action", label: "B", config: {}, position: { x: 1, y: 0 } },
          ],
          edges: [
            { id: "e1", source: "a", target: "b" },
            { id: "e2", source: "b", target: "a" },
          ],
        }),
      }),
    );
    const cycleBody = (await cycleRes.json()) as {
      data: { valid: boolean; errors: string[]; cycleNodes: string[] };
    };
    assert.equal(cycleBody.data.valid, false);
    assert.ok(cycleBody.data.cycleNodes.includes("a"));

    // Create workflow v1
    const createRes = await wfRoute.POST(
      new NextRequest("http://localhost/api/workflows", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          name: `Versioned DAG ${suffix}`,
          description: "v1 description",
          status: "ACTIVE",
          nodes: [
            { id: "t1", kind: "trigger", label: "Start", config: {}, position: { x: 0, y: 0 } },
            {
              id: "act1",
              kind: "action",
              label: "Format v1",
              config: { outputTemplate: { summary: "v1-{{input.topic}}", versionTag: "v1" } },
              position: { x: 1, y: 0 },
            },
          ],
          edges: [{ id: "e1", source: "t1", target: "act1" }],
          inputSchema: {
            type: "object",
            required: ["topic"],
            properties: { topic: { type: "string", minLength: 3 } },
          },
          outputSchema: {
            type: "object",
            required: ["summary"],
            properties: { summary: { type: "string", minLength: 3 } },
          },
        }),
      }),
    );
    assert.equal(createRes.status, 201);
    const created = ((await createRes.json()) as { data: { id: string; version: number } }).data;
    assert.equal(created.version, 1);

    // Update to v2
    const patchRes = await wfIdRoute.PATCH(
      new NextRequest(`http://localhost/api/workflows/${created.id}`, {
        method: "PATCH",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          description: "v2 description",
          changelog: "Switched to v2 label",
          nodes: [
            { id: "t1", kind: "trigger", label: "Start", config: {}, position: { x: 0, y: 0 } },
            {
              id: "act1",
              kind: "action",
              label: "Format v2",
              config: { outputTemplate: { summary: "v2-{{input.topic}}", versionTag: "v2" } },
              position: { x: 1, y: 0 },
            },
          ],
          edges: [{ id: "e1", source: "t1", target: "act1" }],
        }),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(patchRes.status, 200);
    const updated = ((await patchRes.json()) as { data: { version: number; description: string } }).data;
    assert.equal(updated.version, 2);
    assert.equal(updated.description, "v2 description");

    // Restore v1 -> becomes v3 with v1 description
    const restoreRes = await restoreRoute.POST(
      new NextRequest(`http://localhost/api/workflows/${created.id}/versions/1/restore`, {
        method: "POST",
        headers: authHeaders(memberToken),
      }),
      { params: Promise.resolve({ id: created.id, version: "1" }) },
    );
    assert.equal(restoreRes.status, 200);
    const restored = ((await restoreRes.json()) as {
      data: { version: number; description: string };
    }).data;
    assert.equal(restored.version, 3);
    assert.equal(restored.description, "v1 description");

    const detailRes = await wfIdRoute.GET(
      new NextRequest(`http://localhost/api/workflows/${created.id}`, {
        headers: authHeaders(memberToken),
      }),
      { params: Promise.resolve({ id: created.id }) },
    );
    assert.equal(detailRes.status, 200);
    const detail = ((await detailRes.json()) as { data: { versions: unknown[] } }).data;
    assert.equal(detail.versions.length, 3);
  });

  it("executes sequential and parallel waves with search, document RAG, agent, validation, and metrics", async () => {
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const execRoute = await import("../../apps/web/app/api/workflows/[id]/execute/route");
    const analyticsRoute = await import("../../apps/web/app/api/workflows/analytics/route");

    // Ensure at least one LLM provider key works with stubbed fetch for deterministic agent execution
    const prevOpenAi = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-test-dag-key";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("api.openai.com/v1/chat/completions")) {
        return new Response(
          JSON.stringify({
            id: "chatcmpl-dag",
            model: "gpt-4o-mini",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: JSON.stringify({
                    summary: "ESP32 drip irrigation cuts water usage by 45% for small farms.",
                    recommendation: "Deploy 2 moisture probes per zone.",
                  }),
                },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 45, completion_tokens: 22, total_tokens: 67 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const createRes = await wfRoute.POST(
        new NextRequest("http://localhost/api/workflows", {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({
            name: `Parallel Smart Pipeline ${suffix}`,
            status: "ACTIVE",
            nodes: [
              { id: "trig", kind: "trigger", label: "Input Trigger", config: {}, position: { x: 0, y: 1 } },
              {
                id: "ws_search",
                kind: "search",
                label: "Workspace Search",
                config: { query: "{{input.topic}}", searchMode: "workspace", topK: 4 },
                position: { x: 1, y: 0 },
              },
              {
                id: "doc_rag",
                kind: "document",
                label: "Document RAG",
                config: { query: "{{input.topic}}", topK: 4 },
                position: { x: 1, y: 2 },
              },
              {
                id: "synth_agent",
                kind: "agent",
                label: "Research Synthesizer",
                config: {
                  agentType: "researcher",
                  model: "gpt-4o-mini",
                  responseFormat: "json",
                  prompt: "Synthesize {{input.topic}} using upstream hits.",
                },
                position: { x: 2, y: 1 },
              },
              {
                id: "val_step",
                kind: "validation",
                label: "Contract Validator",
                config: { requiredFields: ["summary", "recommendation"], failOnInvalid: true },
                position: { x: 3, y: 1 },
              },
            ],
            edges: [
              { id: "e1", source: "trig", target: "ws_search" },
              { id: "e2", source: "trig", target: "doc_rag" },
              { id: "e3", source: "ws_search", target: "synth_agent" },
              { id: "e4", source: "doc_rag", target: "synth_agent" },
              { id: "e5", source: "synth_agent", target: "val_step" },
            ],
            inputSchema: {
              type: "object",
              required: ["topic"],
              properties: { topic: { type: "string", minLength: 5 } },
            },
          }),
        }),
      );
      assert.equal(createRes.status, 201);
      const wfId = ((await createRes.json()) as { data: { id: string } }).data.id;

      // Input schema check rejects bad payload
      const badRunRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ input: { topic: "ab" }, wait: true }),
        }),
        { params: Promise.resolve({ id: wfId }) },
      );
      assert.equal(badRunRes.status, 400);

      // Valid parallel/sequential run
      const runRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ input: { topic: "ESP32 drip irrigation" }, wait: true }),
        }),
        { params: Promise.resolve({ id: wfId }) },
      );
      assert.equal(runRes.status, 200);
      const exec = ((await runRes.json()) as {
        data: {
          status: string;
          error?: string | null;
          completedNodes: number;
          totalNodes: number;
          tokensUsed: number;
          nodeExecutions: Array<{ nodeId: string; wave: number; status: string; error?: string | null; output: Record<string, unknown> }>;
          logs: Array<{ event: string }>;
        };
      }).data;

      assert.equal(exec.status, "COMPLETED", `Exec failed: ${exec.error} | nodes=${JSON.stringify(exec.nodeExecutions.map((n) => ({ id: n.nodeId, s: n.status, e: n.error })))}`);
      assert.equal(exec.completedNodes, 5);
      assert.equal(exec.totalNodes, 5);
      assert.ok(exec.tokensUsed >= 67);

      const searchNode = exec.nodeExecutions.find((n) => n.nodeId === "ws_search");
      const docNode = exec.nodeExecutions.find((n) => n.nodeId === "doc_rag");
      const valNode = exec.nodeExecutions.find((n) => n.nodeId === "val_step");
      assert.equal(searchNode?.wave, 1);
      assert.equal(docNode?.wave, 1);
      assert.ok(Number(docNode?.output.hitCount ?? 0) >= 1);
      assert.equal(valNode?.output.valid, true);
      assert.ok(exec.logs.some((l) => l.event === "execution.completed"));

      // Analytics reflects real execution records
      const analyticsRes = await analyticsRoute.GET(
        new NextRequest("http://localhost/api/workflows/analytics", {
          headers: authHeaders(memberToken),
        }),
      );
      assert.equal(analyticsRes.status, 200);
      const analytics = ((await analyticsRes.json()) as {
        data: { totalExecutions: number; completedExecutions: number; totalTokens: number };
      }).data;
      assert.ok(analytics.totalExecutions >= 1);
      assert.ok(analytics.completedExecutions >= 1);
      assert.ok(analytics.totalTokens >= 67);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = prevOpenAi;
    }
  });

  it("evaluates conditional branching and skips unselected branch nodes", async () => {
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const execRoute = await import("../../apps/web/app/api/workflows/[id]/execute/route");

    const createRes = await wfRoute.POST(
      new NextRequest("http://localhost/api/workflows", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          name: `Branching DAG ${suffix}`,
          status: "ACTIVE",
          nodes: [
            { id: "start", kind: "trigger", label: "Start", config: {}, position: { x: 0, y: 1 } },
            {
              id: "cond",
              kind: "condition",
              label: "Check Tier",
              config: { expression: 'input.tier == "enterprise"' },
              position: { x: 1, y: 1 },
            },
            {
              id: "ent",
              kind: "action",
              label: "Enterprise Path",
              config: { outputTemplate: { path: "enterprise" } },
              position: { x: 2, y: 0 },
            },
            {
              id: "std",
              kind: "action",
              label: "Standard Path",
              config: { outputTemplate: { path: "standard" } },
              position: { x: 2, y: 2 },
            },
          ],
          edges: [
            { id: "e1", source: "start", target: "cond" },
            { id: "e2", source: "cond", target: "ent", condition: "true" },
            { id: "e3", source: "cond", target: "std", condition: "false" },
          ],
        }),
      }),
    );
    const wfId = ((await createRes.json()) as { data: { id: string } }).data.id;

    // Enterprise true branch
    const resTrue = await execRoute.POST(
      new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({ input: { tier: "enterprise" }, wait: true }),
      }),
      { params: Promise.resolve({ id: wfId }) },
    );
    const execTrue = ((await resTrue.json()) as {
      data: {
        status: string;
        skippedNodes: number;
        nodeExecutions: Array<{ nodeId: string; status: string }>;
      };
    }).data;
    assert.equal(execTrue.status, "COMPLETED");
    assert.equal(execTrue.skippedNodes, 1);
    assert.equal(execTrue.nodeExecutions.find((n) => n.nodeId === "ent")?.status, "COMPLETED");
    assert.equal(execTrue.nodeExecutions.find((n) => n.nodeId === "std")?.status, "SKIPPED");

    // Standard false branch
    const resFalse = await execRoute.POST(
      new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({ input: { tier: "free" }, wait: true }),
      }),
      { params: Promise.resolve({ id: wfId }) },
    );
    const execFalse = ((await resFalse.json()) as {
      data: { nodeExecutions: Array<{ nodeId: string; status: string }> };
    }).data;
    assert.equal(execFalse.nodeExecutions.find((n) => n.nodeId === "std")?.status, "COMPLETED");
    assert.equal(execFalse.nodeExecutions.find((n) => n.nodeId === "ent")?.status, "SKIPPED");
  });

  it("handles retries, fallbacks, timeouts, retry recovery, and live cancellation", async () => {
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const execRoute = await import("../../apps/web/app/api/workflows/[id]/execute/route");
    const retryRoute = await import("../../apps/web/app/api/workflows/executions/[execId]/retry/route");
    const cancelRoute = await import(
      "../../apps/web/app/api/workflows/executions/[execId]/cancel/route"
    );
    const detailRoute = await import("../../apps/web/app/api/workflows/executions/[execId]/route");

    // Wrap global fetch so external HTTPS URLs route smoothly without SSRF private-IP block
    const originalFetch = globalThis.fetch;
    let flakyCount = 0;
    let timeoutFailMode = true;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "https://hooks.nexus.example/flaky") {
        flakyCount += 1;
        if (flakyCount < 3) {
          return new Response(JSON.stringify({ error: "transient 503" }), { status: 503 });
        }
        return new Response(JSON.stringify({ ok: true, attempts: flakyCount }), { status: 200 });
      }
      if (url === "https://hooks.nexus.example/fallback-err") {
        return new Response("gateway error", { status: 502 });
      }
      if (url === "https://hooks.nexus.example/recoverable") {
        if (timeoutFailMode) {
          return await new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          });
        }
        return new Response(JSON.stringify({ recovered: true }), { status: 200 });
      }
      if (url === "https://hooks.nexus.example/long-task") {
        return await new Promise<Response>((resolve, reject) => {
          const t = setTimeout(
            () => resolve(new Response(JSON.stringify({ finished: true }), { status: 200 })),
            2000,
          );
          init?.signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              reject(new Error("aborted"));
            },
            { once: true },
          );
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      // 1) Retry succeeds on 3rd attempt + onError fallback recovers cleanly
      const retryWfRes = await wfRoute.POST(
        new NextRequest("http://localhost/api/workflows", {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({
            name: `Retry & Fallback DAG ${suffix}`,
            status: "ACTIVE",
            nodes: [
              {
                id: "flaky_hook",
                kind: "webhook",
                label: "Flaky Webhook",
                config: {
                  webhookUrl: "https://hooks.nexus.example/flaky",
                  retryCount: 2,
                  retryBackoffMs: 25,
                  timeoutMs: 2000,
                },
                position: { x: 0, y: 0 },
              },
              {
                id: "fb_hook",
                kind: "webhook",
                label: "Fallback Hook",
                config: {
                  webhookUrl: "https://hooks.nexus.example/fallback-err",
                  retryCount: 0,
                  onError: "fallback",
                  fallbackOutput: { summary: "Safe degraded mode response" },
                },
                position: { x: 1, y: 0 },
              },
            ],
            edges: [{ id: "e1", source: "flaky_hook", target: "fb_hook" }],
          }),
        }),
      );
      const retryWfId = ((await retryWfRes.json()) as { data: { id: string } }).data.id;

      const runRetryRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${retryWfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ wait: true }),
        }),
        { params: Promise.resolve({ id: retryWfId }) },
      );
      const retryExec = ((await runRetryRes.json()) as {
        data: {
          status: string;
          nodeExecutions: Array<{ nodeId: string; attempts: number; output: Record<string, unknown> }>;
        };
      }).data;
      assert.equal(retryExec.status, "COMPLETED");
      assert.equal(retryExec.nodeExecutions.find((n) => n.nodeId === "flaky_hook")?.attempts, 3);
      assert.equal(
        retryExec.nodeExecutions.find((n) => n.nodeId === "fb_hook")?.output.fallbackUsed,
        true,
      );

      // 2) Timeout triggers FAILED -> recovery via retry endpoint completes
      const timeoutWfRes = await wfRoute.POST(
        new NextRequest("http://localhost/api/workflows", {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({
            name: `Timeout & Recovery ${suffix}`,
            status: "ACTIVE",
            nodes: [
              {
                id: "slow_hook",
                kind: "webhook",
                label: "Recoverable Webhook",
                config: {
                  webhookUrl: "https://hooks.nexus.example/recoverable",
                  retryCount: 0,
                  timeoutMs: 120,
                  onError: "fail",
                },
                position: { x: 0, y: 0 },
              },
            ],
            edges: [],
          }),
        }),
      );
      const timeoutWfId = ((await timeoutWfRes.json()) as { data: { id: string } }).data.id;
      const timedOutRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${timeoutWfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ wait: true }),
        }),
        { params: Promise.resolve({ id: timeoutWfId }) },
      );
      const timedOutExec = ((await timedOutRes.json()) as {
        data: { id: string; status: string; error: string };
      }).data;
      assert.equal(timedOutExec.status, "FAILED");
      assert.ok(timedOutExec.error.includes("timed out"));

      timeoutFailMode = false;
      const recoveredRes = await retryRoute.POST(
        new NextRequest(`http://localhost/api/workflows/executions/${timedOutExec.id}/retry`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ wait: true }),
        }),
        { params: Promise.resolve({ execId: timedOutExec.id }) },
      );
      const recoveredExec = ((await recoveredRes.json()) as { data: { status: string } }).data;
      assert.equal(recoveredExec.status, "COMPLETED");

      // 3) Live cancellation aborts in-flight run
      const cancelWfRes = await wfRoute.POST(
        new NextRequest("http://localhost/api/workflows", {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({
            name: `Cancellable DAG ${suffix}`,
            status: "ACTIVE",
            nodes: [
              {
                id: "long_step",
                kind: "webhook",
                label: "Long Running Step",
                config: { webhookUrl: "https://hooks.nexus.example/long-task", timeoutMs: 10000 },
                position: { x: 0, y: 0 },
              },
              {
                id: "after_step",
                kind: "action",
                label: "Downstream Step",
                config: { outputTemplate: { done: true } },
                position: { x: 1, y: 0 },
              },
            ],
            edges: [{ id: "e1", source: "long_step", target: "after_step" }],
          }),
        }),
      );
      const cancelWfId = ((await cancelWfRes.json()) as { data: { id: string } }).data.id;
      const asyncRunRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${cancelWfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ wait: false }),
        }),
        { params: Promise.resolve({ id: cancelWfId }) },
      );
      assert.equal(asyncRunRes.status, 202);
      const asyncExecId = ((await asyncRunRes.json()) as { data: { id: string } }).data.id;

      await new Promise((r) => setTimeout(r, 60));
      const cancelRes = await cancelRoute.POST(
        new NextRequest(`http://localhost/api/workflows/executions/${asyncExecId}/cancel`, {
          method: "POST",
          headers: authHeaders(memberToken),
        }),
        { params: Promise.resolve({ execId: asyncExecId }) },
      );
      assert.equal(cancelRes.status, 200);
      await new Promise((r) => setTimeout(r, 60));

      const afterCancelRes = await detailRoute.GET(
        new NextRequest(`http://localhost/api/workflows/executions/${asyncExecId}`, {
          headers: authHeaders(memberToken),
        }),
        { params: Promise.resolve({ execId: asyncExecId }) },
      );
      const finalCancelled = ((await afterCancelRes.json()) as {
        data: { status: string; nodeExecutions: Array<{ status: string }> };
      }).data;
      assert.equal(finalCancelled.status, "CANCELLED");
      assert.ok(finalCancelled.nodeExecutions.every((n) => n.status === "CANCELLED"));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("supports human approval gates, cron scheduling, and n8n independence", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { computeNextCronRun, validateCronExpression } = await import(
      "../../apps/web/lib/workflow-cron"
    );
    const wfRoute = await import("../../apps/web/app/api/workflows/route");
    const execRoute = await import("../../apps/web/app/api/workflows/[id]/execute/route");
    const approveRoute = await import(
      "../../apps/web/app/api/workflows/executions/[execId]/approve/route"
    );
    const scheduleRoute = await import("../../apps/web/app/api/workflows/schedules/route");
    const runDueRoute = await import("../../apps/web/app/api/workflows/schedules/run-due/route");

    // Verify cron helpers
    assert.equal(validateCronExpression("*/15 * * * *").valid, true);
    assert.equal(validateCronExpression("bad cron").valid, false);
    const nextRun = computeNextCronRun("*/5 * * * *", new Date("2026-06-01T10:02:00Z"));
    assert.equal(nextRun.toISOString(), "2026-06-01T10:05:00.000Z");

    // 1) Approval workflow + optional n8n node (proving execution stays independent when n8n is offline)
    const prevN8n = process.env.N8N_WEBHOOK_URL;
    process.env.N8N_WEBHOOK_URL = `${mockBaseUrl}/nonexistent-n8n-endpoint`;
    try {
      const wfRes = await wfRoute.POST(
        new NextRequest("http://localhost/api/workflows", {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({
            name: `Approval & n8n Independent DAG ${suffix}`,
            status: "ACTIVE",
            nodes: [
              { id: "t1", kind: "trigger", label: "Start", config: {}, position: { x: 0, y: 0 } },
              {
                id: "n8n_opt",
                kind: "n8n",
                label: "Optional External Sync",
                config: { required: false, prompt: "Sync summary" },
                position: { x: 1, y: 0 },
              },
              {
                id: "gate",
                kind: "approval",
                label: "Manager Signoff",
                config: { approvalPrompt: "Approve publishing {{input.topic}}?" },
                position: { x: 2, y: 0 },
              },
              {
                id: "pub",
                kind: "action",
                label: "Publish Report",
                config: { outputTemplate: { published: true, topic: "{{input.topic}}" } },
                position: { x: 3, y: 0 },
              },
            ],
            edges: [
              { id: "e1", source: "t1", target: "n8n_opt" },
              { id: "e2", source: "n8n_opt", target: "gate" },
              { id: "e3", source: "gate", target: "pub" },
            ],
          }),
        }),
      );
      const wfId = ((await wfRes.json()) as { data: { id: string } }).data.id;

      // Run 1 -> pauses at approval gate after optional n8n fallback completes
      const pauseRes = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ input: { topic: "Autonomous Grid Plan" }, wait: true }),
        }),
        { params: Promise.resolve({ id: wfId }) },
      );
      const pausedExec = ((await pauseRes.json()) as {
        data: {
          id: string;
          status: string;
          pausedNodeId: string;
          nodeExecutions: Array<{ nodeId: string; status: string; output: Record<string, unknown> }>;
        };
      }).data;
      assert.equal(pausedExec.status, "PAUSED_APPROVAL");
      assert.equal(pausedExec.pausedNodeId, "gate");
      assert.equal(pausedExec.nodeExecutions.find((n) => n.nodeId === "n8n_opt")?.status, "COMPLETED");
      assert.equal(
        pausedExec.nodeExecutions.find((n) => n.nodeId === "n8n_opt")?.output.n8nSkipped,
        true,
      );
      assert.equal(pausedExec.nodeExecutions.find((n) => n.nodeId === "pub")?.status, "PENDING");

      // Approve -> completes downstream "pub" node
      const approvedRes = await approveRoute.POST(
        new NextRequest(`http://localhost/api/workflows/executions/${pausedExec.id}/approve`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ decision: "approve", note: "Looks solid", wait: true }),
        }),
        { params: Promise.resolve({ execId: pausedExec.id }) },
      );
      const approvedExec = ((await approvedRes.json()) as {
        data: { status: string; output: { result: { published: boolean } } };
      }).data;
      assert.equal(approvedExec.status, "COMPLETED");
      assert.equal(approvedExec.output.result.published, true);

      // Run 2 -> Reject cancels cleanly
      const pause2Res = await execRoute.POST(
        new NextRequest(`http://localhost/api/workflows/${wfId}/execute`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ input: { topic: "Rejected Plan" }, wait: true }),
        }),
        { params: Promise.resolve({ id: wfId }) },
      );
      const paused2Id = ((await pause2Res.json()) as { data: { id: string } }).data.id;
      const rejectedRes = await approveRoute.POST(
        new NextRequest(`http://localhost/api/workflows/executions/${paused2Id}/approve`, {
          method: "POST",
          headers: authHeaders(memberToken),
          body: JSON.stringify({ decision: "reject", note: "Needs budget check" }),
        }),
        { params: Promise.resolve({ execId: paused2Id }) },
      );
      const rejectedExec = ((await rejectedRes.json()) as { data: { status: string; error: string } }).data;
      assert.equal(rejectedExec.status, "CANCELLED");
      assert.ok(rejectedExec.error.includes("Needs budget check"));
    } finally {
      if (prevN8n === undefined) delete process.env.N8N_WEBHOOK_URL;
      else process.env.N8N_WEBHOOK_URL = prevN8n;
    }

    // 2) Recurring Schedule creation & due execution
    const schedWfRes = await wfRoute.POST(
      new NextRequest("http://localhost/api/workflows", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          name: `Scheduled Digest ${suffix}`,
          status: "ACTIVE",
          nodes: [
            { id: "s1", kind: "trigger", label: "Cron Trigger", config: {}, position: { x: 0, y: 0 } },
            {
              id: "s2",
              kind: "action",
              label: "Digest Formatter",
              config: { outputTemplate: { digest: "Daily report for {{input.scope}}" } },
              position: { x: 1, y: 0 },
            },
          ],
          edges: [{ id: "e1", source: "s1", target: "s2" }],
        }),
      }),
    );
    const schedWfId = ((await schedWfRes.json()) as { data: { id: string } }).data.id;

    const createSchedRes = await scheduleRoute.POST(
      new NextRequest("http://localhost/api/workflows/schedules", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({
          workflowId: schedWfId,
          name: `Hourly Sync ${suffix}`,
          cronExpr: "0 * * * *",
          inputPayload: { scope: "agri-ops" },
          enabled: true,
        }),
      }),
    );
    assert.equal(createSchedRes.status, 201);
    const sched = ((await createSchedRes.json()) as { data: { id: string } }).data;

    // Move nextRunAt into the past to verify run-due executes scheduled jobs
    await prisma.workflowSchedule.update({
      where: { id: sched.id },
      data: { nextRunAt: new Date(Date.now() - 60_000) },
    });

    const runDueRes = await runDueRoute.POST(
      new NextRequest("http://localhost/api/workflows/schedules/run-due", {
        method: "POST",
        headers: authHeaders(memberToken),
        body: JSON.stringify({ wait: true }),
      }),
    );
    assert.equal(runDueRes.status, 200);
    const dueData = ((await runDueRes.json()) as {
      data: { triggeredCount: number; triggered: Array<{ scheduleId: string; status: string }> };
    }).data;
    const hit = dueData.triggered.find((t) => t.scheduleId === sched.id);
    assert.ok(hit);
    assert.equal(hit.status, "COMPLETED");

    const updatedSched = await prisma.workflowSchedule.findUnique({ where: { id: sched.id } });
    assert.equal(updatedSched?.runCount, 1);
    assert.ok(updatedSched && updatedSched.nextRunAt.getTime() > Date.now());
  });
});
