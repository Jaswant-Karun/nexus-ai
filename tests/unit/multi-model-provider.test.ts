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

const ENV_KEYS = [
  "GOOGLE_AI_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "XAI_API_KEY",
  "DEEPSEEK_API_KEY",
  "OLLAMA_ENABLED",
  "OLLAMA_DISABLED",
  "AI_PRIMARY_PROVIDER",
  "AI_FALLBACK_PROVIDERS",
] as const;

describe("Multi-Model AI Provider Architecture (TypeScript Web Layer)", () => {
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
      process.env[k] = "";
    }
    process.env.OLLAMA_DISABLED = "true";
    process.env.OLLAMA_ENABLED = "false";
    process.env.AI_PRIMARY_PROVIDER = "gemini";
    process.env.AI_FALLBACK_PROVIDERS = "anthropic,openai,deepseek,grok,ollama";
  });

  afterEach(() => {
    mock.restoreAll();
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it("throws ProviderError 503 when no providers are configured", async () => {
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
    process.env.GOOGLE_AI_API_KEY = "gem-test-key";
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

  it("routes Gemini-only configuration including structured JSON and usage tracking", async () => {
    process.env.GOOGLE_AI_API_KEY = "gem-only-key";
    let capturedBody: Record<string, unknown> | null = null;

    mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
      assert.ok(String(url).includes("generativelanguage.googleapis.com"));
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: '{"plan":"ready"}' }] }, finishReason: "STOP" },
          ],
          usageMetadata: {
            promptTokenCount: 18,
            candidatesTokenCount: 6,
            totalTokenCount: 24,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { getUsageStore } = await import("../../apps/web/lib/ai/usage");

    const res = await chat({
      model: "gemini-2.5-pro",
      responseFormat: "json",
      messages: [{ role: "user", content: "Produce JSON plan" }],
    });

    assert.equal(res.provider, "gemini");
    assert.equal(res.content, '{"plan":"ready"}');
    assert.equal(res.usage.totalTokens, 24);
    assert.equal(
      (capturedBody?.generationConfig as Record<string, unknown> | undefined)?.responseMimeType,
      "application/json",
    );
    assert.ok(getUsageStore().getSummary().some((s) => s.provider === "gemini"));
  });

  it("routes OpenAI-only configuration cleanly", async () => {
    process.env.OPENAI_API_KEY = "sk-openai-only";

    mock.method(globalThis, "fetch", async (url: string | URL) => {
      assert.ok(String(url).includes("api.openai.com"));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "OpenAI OK" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const res = await chat({
      model: "auto",
      messages: [{ role: "user", content: "Ping" }],
    });
    assert.equal(res.provider, "openai");
    assert.equal(res.content, "OpenAI OK");
  });

  it("falls back automatically across multiple providers and supports SSE streaming fallback", async () => {
    process.env.GOOGLE_AI_API_KEY = "gem-key-1";
    process.env.ANTHROPIC_API_KEY = "ant-key-2";
    process.env.OPENAI_API_KEY = "sk-key-3";
    const attempted: string[] = [];

    mock.method(globalThis, "fetch", async (url: string | URL) => {
      const s = String(url);
      if (s.includes("generativelanguage.googleapis.com")) {
        attempted.push("gemini");
        return new Response(JSON.stringify({ error: { message: "Rate limit" } }), { status: 429 });
      }
      if (s.includes("api.anthropic.com")) {
        attempted.push("anthropic");
        return new Response(JSON.stringify({ error: { message: "Service unavailable" } }), { status: 503 });
      }
      if (s.includes("api.openai.com")) {
        attempted.push("openai");
        if (s.includes("chat/completions")) {
          // Return SSE stream when stream requested or JSON when non-stream
          return new Response(
            [
              'data: {"choices":[{"delta":{"content":"Stream "}}]}\n\n',
              'data: {"choices":[{"delta":{"content":"Fallback!"}}]}\n\n',
              'data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":4,"total_tokens":9}}\n\n',
              "data: [DONE]\n\n",
            ].join(""),
            { status: 200, headers: { "Content-Type": "text/event-stream" } },
          );
        }
      }
      return new Response("unexpected", { status: 500 });
    });

    const { streamChat } = await import("../../apps/web/lib/ai/nexus");
    const chunks: string[] = [];
    let fellBack = false;
    let resolvedProvider = "";

    for await (const ev of streamChat({
      model: "auto",
      messages: [{ role: "user", content: "Test fallback stream" }],
    })) {
      if (ev.type === "delta" && ev.content) chunks.push(ev.content);
      if (ev.type === "done") {
        fellBack = Boolean(ev.fellBack);
        resolvedProvider = String(ev.provider ?? "");
      }
    }

    assert.equal(chunks.join(""), "Stream Fallback!");
    assert.equal(resolvedProvider, "openai");
    assert.equal(fellBack, true);
    assert.ok(attempted.includes("gemini"));
    assert.ok(attempted.includes("anthropic"));
    assert.equal(attempted[attempted.length - 1], "openai");
  });

  it("normalizes request timeouts into ProviderError 408", async () => {
    process.env.OPENAI_API_KEY = "sk-timeout-only";
    process.env.AI_PRIMARY_PROVIDER = "openai";

    mock.method(globalThis, "fetch", async () => {
      const err = new DOMException("The operation was aborted due to timeout", "TimeoutError");
      throw err;
    });

    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { ProviderError } = await import("../../apps/web/lib/ai/errors");

    await assert.rejects(
      () =>
        chat({
          model: "gpt-4o",
          timeoutMs: 250,
          messages: [{ role: "user", content: "Hello" }],
        }),
      (err: unknown) => err instanceof ProviderError && err.status === 408,
    );
  });

  it("verifies /api/models never reports unreachable Ollama as available and /api/admin/models enforces RBAC + hides API keys", async () => {
    const secretGemini = "AIzaTestSuperSecretShouldNotLeak1234";
    process.env.GOOGLE_AI_API_KEY = secretGemini;
    process.env.OLLAMA_DISABLED = "false";
    process.env.OLLAMA_ENABLED = "true";

    mock.method(globalThis, "fetch", async () => {
      throw new Error("ECONNREFUSED 127.0.0.1:11434");
    });

    const { GET: getPublicModels } = await import("../../apps/web/app/api/models/route");
    const pubRes = await getPublicModels();
    assert.equal(pubRes.status, 200);
    const pubText = await pubRes.text();
    assert.ok(!pubText.includes(secretGemini));
    const pubJson = JSON.parse(pubText) as {
      providers: Array<{ id: string; available: boolean }>;
    };
    const ollamaProv = pubJson.providers.find((p) => p.id === "ollama");
    assert.equal(ollamaProv?.available, false);

    const { GET: getAdminModels } = await import("../../apps/web/app/api/admin/models/route");
    const { signToken } = await import("../../apps/web/lib/auth");

    // Unauthenticated -> 401
    const unauthReq = new NextRequest("http://localhost:3000/api/admin/models");
    const unauthRes = await getAdminModels(unauthReq);
    assert.equal(unauthRes.status, 401);

    // Non-admin member -> 403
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

    // Admin -> 200 with zero API key strings leaked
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
    const adminText = await adminRes.text();
    assert.ok(!adminText.includes(secretGemini));
    const adminJson = JSON.parse(adminText) as {
      success: boolean;
      data: { primaryProvider: string; providers: Array<{ id: string; configured: boolean }> };
    };
    assert.equal(adminJson.success, true);
    assert.equal(adminJson.data.primaryProvider, "gemini");
    assert.equal(
      adminJson.data.providers.find((p) => p.id === "gemini")?.configured,
      true,
    );
  });
});
