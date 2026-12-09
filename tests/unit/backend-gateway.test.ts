import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(process.cwd(), "../../.env.local"),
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
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-minimum-32-chars";
  }
}

loadEnvFallback();

describe("NEXUS Web-to-Backend Gateway Integration", () => {
  let mockServer: http.Server;
  let mockPort = 0;
  let capturedHeaders: http.IncomingHttpHeaders = {};
  let flakyGetHits = 0;
  let postHits = 0;

  let signToken: typeof import("../../apps/web/lib/auth.ts").signToken;
  let aiProxyGet: typeof import("../../apps/web/app/api/ai/[...path]/route.ts").GET;
  let orchPost: typeof import("../../apps/web/app/api/orchestration/[action]/route.ts").POST;
  let agentsCatalogGet: typeof import("../../apps/web/app/api/agents/catalog/route.ts").GET;

  let prevAiUrl: string | undefined;
  let prevCoreUrl: string | undefined;
  let prevApiBaseUrl: string | undefined;

  before(async () => {
    mockServer = http.createServer((req, res) => {
      capturedHeaders = req.headers;
      if (req.url?.startsWith("/api/v1/agents/list")) {
        flakyGetHits += 1;
        if (flakyGetHits === 1) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ detail: "warming up" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            active_provider: "ollama",
            active_model: "llama3.2",
            total: 1,
            agents: [{ type: "research", name: "Research Agent" }],
          }),
        );
        return;
      }

      if (req.url?.startsWith("/v1/orchestration/plan")) {
        postHits += 1;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            request_id: req.headers["x-request-id"],
            status: "planned",
            steps: ["Step 1"],
          }),
        );
        return;
      }

      if (req.url?.startsWith("/slow")) {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          }
        }, 500);
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, "127.0.0.1", () => {
        const addr = mockServer.address();
        mockPort = typeof addr === "object" && addr ? addr.port : 0;
        resolve();
      });
    });

    prevAiUrl = process.env.AI_SERVICE_URL;
    prevCoreUrl = process.env.CORE_API_URL;
    prevApiBaseUrl = process.env.API_BASE_URL;

    process.env.AI_SERVICE_URL = `http://127.0.0.1:${mockPort}`;
    process.env.CORE_API_URL = `http://127.0.0.1:${mockPort}`;
    process.env.API_BASE_URL = `http://127.0.0.1:${mockPort}`;

    ({ signToken } = await import("../../apps/web/lib/auth.ts"));
    ({ GET: aiProxyGet } = await import("../../apps/web/app/api/ai/[...path]/route.ts"));
    ({ POST: orchPost } = await import("../../apps/web/app/api/orchestration/[action]/route.ts"));
    ({ GET: agentsCatalogGet } = await import("../../apps/web/app/api/agents/catalog/route.ts"));
  });

  after(async () => {
    if (prevAiUrl !== undefined) process.env.AI_SERVICE_URL = prevAiUrl;
    else delete process.env.AI_SERVICE_URL;
    if (prevCoreUrl !== undefined) process.env.CORE_API_URL = prevCoreUrl;
    else delete process.env.CORE_API_URL;
    if (prevApiBaseUrl !== undefined) process.env.API_BASE_URL = prevApiBaseUrl;
    else delete process.env.API_BASE_URL;

    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  });

  it("rejects unauthenticated requests to BFF proxy and catalog routes", async () => {
    const unauthCatalog = await agentsCatalogGet(new NextRequest("http://localhost:3000/api/agents/catalog"));
    assert.equal(unauthCatalog.status, 401);

    const unauthOrch = await orchPost(
      new NextRequest("http://localhost:3000/api/orchestration/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ problem: "Design resilient microservices architecture" }),
      }),
      { params: Promise.resolve({ action: "plan" }) },
    );
    assert.equal(unauthOrch.status, 401);
  });

  it("retries transient GET 503 safely and propagates auth + X-Request-Id headers", async () => {
    flakyGetHits = 0;
    const jwt = await signToken({
      sub: "usr-bff-test",
      email: "bff@nexus.test",
      name: "BFF Tester",
      role: "MEMBER",
      orgId: "org-bff-1",
      authType: "jwt",
    });

    const res = await agentsCatalogGet(
      new NextRequest("http://localhost:3000/api/agents/catalog", {
        headers: {
          Authorization: `Bearer ${jwt}`,
          "X-Request-Id": "req-web-catalog-1",
        },
      }),
    );

    assert.equal(res.status, 200);
    assert.equal(flakyGetHits, 2);
    assert.equal(res.headers.get("X-Request-Id"), "req-web-catalog-1");
    assert.equal(capturedHeaders["x-user-id"], "usr-bff-test");
    assert.equal(capturedHeaders["x-org-id"], "org-bff-1");
    assert.equal(capturedHeaders["x-user-role"], "MEMBER");
    const body = (await res.json()) as { agents: Array<{ type: string }> };
    assert.equal(body.agents[0].type, "research");
  });

  it("enforces admin role on export-training-data proxy path and validates orchestration input", async () => {
    const memberJwt = await signToken({
      sub: "usr-bff-member",
      email: "member@nexus.test",
      name: "Member",
      role: "MEMBER",
      orgId: "org-bff-1",
      authType: "jwt",
    });

    const forbidden = await aiProxyGet(
      new NextRequest("http://localhost:3000/api/ai/api/v1/nexus-agent/export-training-data", {
        headers: { Authorization: `Bearer ${memberJwt}` },
      }),
      { params: Promise.resolve({ path: ["api", "v1", "nexus-agent", "export-training-data"] }) },
    );
    assert.equal(forbidden.status, 403);

    const badOrch = await orchPost(
      new NextRequest("http://localhost:3000/api/orchestration/plan", {
        method: "POST",
        headers: { Authorization: `Bearer ${memberJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ problem: "short" }),
      }),
      { params: Promise.resolve({ action: "plan" }) },
    );
    assert.equal(badOrch.status, 400);

    const okOrch = await orchPost(
      new NextRequest("http://localhost:3000/api/orchestration/plan", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${memberJwt}`,
          "Content-Type": "application/json",
          "X-Request-Id": "req-orch-1",
        },
        body: JSON.stringify({ problem: "Build a fault-tolerant distributed task queue with PostgreSQL" }),
      }),
      { params: Promise.resolve({ action: "plan" }) },
    );
    assert.equal(okOrch.status, 200);
    assert.equal(postHits, 1);
  });

  it("returns 503 SERVICE_UNAVAILABLE gracefully when backend service is offline", async () => {
    const { proxyToUpstream } = await import("../../apps/web/lib/backend-client.ts");
    const jwt = await signToken({
      sub: "usr-offline-check",
      email: "off@nexus.test",
      name: "Off Tester",
      role: "MEMBER",
      orgId: "org-1",
      authType: "jwt",
    });

    process.env.AI_SERVICE_URL = "http://127.0.0.1:59999";
    try {
      const offlineRes = await proxyToUpstream({
        service: "ai-service",
        path: "/api/v1/agents/list",
        req: new NextRequest("http://localhost:3000/api/agents/catalog", {
          headers: { Authorization: `Bearer ${jwt}` },
        }),
        method: "GET",
        timeoutMs: 1000,
        maxGetRetries: 1,
        requestId: "req-offline-503",
      });

      assert.equal(offlineRes.status, 503);
      const body = (await offlineRes.json()) as { success: boolean; code: string; request_id: string };
      assert.equal(body.success, false);
      assert.equal(body.code, "UPSTREAM_UNAVAILABLE");
      assert.equal(body.request_id, "req-offline-503");
    } finally {
      process.env.AI_SERVICE_URL = `http://127.0.0.1:${mockPort}`;
    }
  });
});
