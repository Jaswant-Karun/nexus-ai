import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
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
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
}

loadEnvFallback();

describe("Local Model AI Architecture (TypeScript Web Layer)", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    savedEnv.NEXUS_LOCAL_DISABLED = process.env.NEXUS_LOCAL_DISABLED;
    savedEnv.AI_SERVICE_URL = process.env.AI_SERVICE_URL;
    delete process.env.NEXUS_LOCAL_DISABLED;
    process.env.AI_SERVICE_URL = "http://127.0.0.1:8001";
  });

  afterEach(() => {
    mock.restoreAll();
    if (savedEnv.NEXUS_LOCAL_DISABLED === undefined) delete process.env.NEXUS_LOCAL_DISABLED;
    else process.env.NEXUS_LOCAL_DISABLED = savedEnv.NEXUS_LOCAL_DISABLED;
    if (savedEnv.AI_SERVICE_URL === undefined) delete process.env.AI_SERVICE_URL;
    else process.env.AI_SERVICE_URL = savedEnv.AI_SERVICE_URL;
  });

  it("throws ProviderError 503 when local engine is disabled", async () => {
    process.env.NEXUS_LOCAL_DISABLED = "true";
    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { ProviderError } = await import("../../apps/web/lib/ai/errors");

    await assert.rejects(
      () =>
        chat({
          model: "auto",
          messages: [{ role: "user", content: "Hello" }],
        }),
      (err: unknown) => err instanceof ProviderError && err.status === 503,
    );
  });

  it("throws ProviderError 400 for an unknown explicit model ID", async () => {
    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { ProviderError } = await import("../../apps/web/lib/ai/errors");

    await assert.rejects(
      () =>
        chat({
          model: "invalid-nonexistent-model",
          messages: [{ role: "user", content: "Hello" }],
        }),
      (err: unknown) => err instanceof ProviderError && err.status === 400,
    );
  });

  it("routes nexus-local-llm including structured JSON and usage tracking", async () => {
    let capturedBody: Record<string, unknown> | null = null;

    mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
      assert.ok(String(url).includes("/api/v1/models/complete"));
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          content: '{"plan":"ready"}',
          model: "nexus-local-llm",
          prompt_tokens: 18,
          completion_tokens: 6,
          total_tokens: 24,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { getUsageStore } = await import("../../apps/web/lib/ai/usage");

    const res = await chat({
      model: "nexus-local-llm",
      responseFormat: "json",
      messages: [{ role: "user", content: "Produce JSON plan" }],
    });

    assert.equal(res.provider, "nexus-local");
    assert.equal(res.content, '{"plan":"ready"}');
    assert.equal(res.usage.totalTokens, 24);
    assert.equal(capturedBody?.response_format, "json");
    assert.ok(getUsageStore().getSummary().some((s) => s.provider === "nexus-local"));
  });

  it("routes auto model selection to local NEXUS engine cleanly", async () => {
    mock.method(globalThis, "fetch", async (url: string | URL) => {
      assert.ok(String(url).includes("/api/v1/models/complete"));
      return new Response(
        JSON.stringify({
          content: "Local Engine OK",
          model: "nexus-local-llm",
          prompt_tokens: 10,
          completion_tokens: 4,
          total_tokens: 14,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const res = await chat({
      model: "auto",
      messages: [{ role: "user", content: "Ping" }],
    });
    assert.equal(res.provider, "nexus-local");
    assert.equal(res.content, "Local Engine OK");
  });

  it("supports streaming through nexus-local cleanly", async () => {
    mock.method(globalThis, "fetch", async (url: string | URL) => {
      assert.ok(String(url).includes("/api/v1/models/complete"));
      return new Response(
        JSON.stringify({
          content: "Local Stream OK!",
          model: "nexus-local-llm",
          prompt_tokens: 5,
          completion_tokens: 4,
          total_tokens: 9,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { streamChat } = await import("../../apps/web/lib/ai/nexus");
    const chunks: string[] = [];
    let resolvedProvider = "";

    for await (const ev of streamChat({
      model: "auto",
      messages: [{ role: "user", content: "Test local stream" }],
    })) {
      if (ev.type === "delta" && ev.content) chunks.push(ev.content);
      if (ev.type === "done") {
        resolvedProvider = String(ev.provider ?? "");
      }
    }

    assert.equal(chunks.join(""), "Local Stream OK!");
    assert.equal(resolvedProvider, "nexus-local");
  });

  it("normalizes request timeouts into ProviderError 408", async () => {
    mock.method(globalThis, "fetch", async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { ProviderError } = await import("../../apps/web/lib/ai/errors");

    await assert.rejects(
      () =>
        chat({
          model: "nexus-local-llm",
          timeoutMs: 250,
          messages: [{ role: "user", content: "Hello" }],
        }),
      (err: unknown) => err instanceof ProviderError && err.status === 408,
    );
  });

  it("verifies /api/models reports local provider without external keys and /api/admin/models enforces RBAC", async () => {
    mock.method(globalThis, "fetch", async () => {
      throw new Error("ECONNREFUSED 127.0.0.1:8001");
    });

    const { GET: getPublicModels } = await import("../../apps/web/app/api/models/route");
    const pubRes = await getPublicModels();
    assert.equal(pubRes.status, 200);
    const pubJson = (await pubRes.json()) as {
      providers: Array<{ id: string; requiresApiKey?: boolean }>;
    };
    const localProv = pubJson.providers.find((p) => p.id === "nexus-local");
    assert.ok(localProv);
    assert.equal(localProv.requiresApiKey, false);
    assert.equal(pubJson.providers.some((p) => p.id === "ollama"), false);

    const { GET: getAdminModels } = await import("../../apps/web/app/api/admin/models/route");
    const { signToken } = await import("../../apps/web/lib/auth");

    const unauthReq = new NextRequest("http://localhost:3000/api/admin/models");
    const unauthRes = await getAdminModels(unauthReq);
    assert.equal(unauthRes.status, 401);

    const memberToken = await signToken({
      sub: "user-member-1",
      email: "member@nexus.local",
      name: "Member User",
      role: "MEMBER",
      orgId: "org-1",
    });
    const memberReq = new NextRequest("http://localhost:3000/api/admin/models", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    const memberRes = await getAdminModels(memberReq);
    assert.equal(memberRes.status, 403);

    const adminToken = await signToken({
      sub: "user-admin-1",
      email: "admin@nexus.local",
      name: "Admin User",
      role: "ADMIN",
      orgId: "org-1",
    });
    const adminReq = new NextRequest("http://localhost:3000/api/admin/models", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminRes = await getAdminModels(adminReq);
    assert.equal(adminRes.status, 200);
  });
});
