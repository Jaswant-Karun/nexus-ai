import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../packages/config/index.ts";
import { apiError, apiSuccess } from "../../apps/web/lib/api-response.ts";
import { resolveChain } from "../../apps/web/lib/ai/router.ts";

describe("NEXUS AI architecture stability checks", () => {
  it("loads standardized configuration with expected fallback defaults", () => {
    const cfg = loadConfig();
    assert.ok(cfg.apiGatewayUrl.startsWith("http"));
    assert.ok(cfg.aiServiceUrl.startsWith("http"));
    assert.ok(cfg.databaseUrl.startsWith("postgresql://"));
    assert.ok(cfg.redisUrl.startsWith("redis://"));
    assert.ok(cfg.qdrantUrl.startsWith("http"));
  });

  it("formats standardized API success and error responses", async () => {
    const okRes = apiSuccess({ status: "ok" }, 200);
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as { success: boolean; data: { status: string }; timestamp: string };
    assert.equal(okBody.success, true);
    assert.equal(okBody.data.status, "ok");
    assert.ok(typeof okBody.timestamp === "string");

    const errRes = apiError("Validation failed", 400, "problem is required");
    assert.equal(errRes.status, 400);
    const errBody = (await errRes.json()) as { success: boolean; error: string; detail?: string };
    assert.equal(errBody.success, false);
    assert.equal(errBody.error, "Validation failed");
    assert.equal(errBody.detail, "problem is required");
  });

  it("classifies coding and general prompts deterministically in auto router", () => {
    const codingDecision = resolveChain("auto", [
      { role: "user", content: "Write a TypeScript function to validate a JWT token" },
    ]);
    assert.equal(codingDecision.category, "coding");
    assert.ok(Array.isArray(codingDecision.chain));

    const explicitDecision = resolveChain("gemini-2.5-flash", [
      { role: "user", content: "Hello" },
    ]);
    assert.equal(explicitDecision.chain[0], "gemini-2.5-flash");
  });
});
