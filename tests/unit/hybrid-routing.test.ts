import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { evaluateHybridExecutionTarget, redactPromptPii } from "../../apps/web/lib/ai/router";

for (const file of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), ".env.local"),
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(process.cwd(), "../../.env.local"),
]) {
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

test.describe("NEXUS AI Hybrid Edge (Snapdragon) & Cloud Routing", () => {
  test("scrubs Bearer tokens, API keys, emails, and phones on-device", () => {
    const res = redactPromptPii(
      "Call jane.doe@nexus.ai at 415-555-0199 with Bearer topsecretjwt123 and nx_live_abcd12345678",
    );
    assert.equal(res.redactionCount, 4);
    assert.equal(res.redactedText.includes("jane.doe@nexus.ai"), false);
    assert.equal(res.redactedText.includes("topsecretjwt123"), false);
    assert.equal(res.redactedText.includes("nx_live_abcd12345678"), false);
    assert.ok(res.signals.includes("email"));
    assert.ok(res.signals.includes("nexus_api_token"));
  });

  test("routes to on_device_npu only when npuAvailable is true, otherwise CPU fallback or hybrid privacy shield", () => {
    const npuDecision = evaluateHybridExecutionTarget(
      [{ role: "user", content: "Summarize binary search time complexity" }],
      { isSnapdragon: true, npuAvailable: true, totalRamMb: 12288, preferEdge: true },
    );
    assert.equal(npuDecision.recommendedTier, "on_device_npu");
    assert.equal(npuDecision.recommendedEdgeModel, "Llama-3.2-3B-Instruct (W4A16)");

    const cpuFallback = evaluateHybridExecutionTarget(
      [{ role: "user", content: "Summarize binary search time complexity" }],
      { isSnapdragon: false, npuAvailable: false, totalRamMb: 8192, preferEdge: true },
    );
    assert.equal(cpuFallback.recommendedTier, "on_device_cpu_fallback");

    const hybridPrivacy = evaluateHybridExecutionTarget(
      [{ role: "user", content: "Analyze deep research PDF for user@example.com" }],
      { isSnapdragon: true, npuAvailable: true, totalRamMb: 12288, privacyShield: true },
    );
    assert.equal(hybridPrivacy.recommendedTier, "hybrid_privacy_shield");
    assert.equal(hybridPrivacy.redactionCount, 1);
  });

  test("serves authenticated POST /api/ai/hybrid-route with input validation", async () => {
    const [{ POST }, { signToken }] = await Promise.all([
      import("../../apps/web/app/api/ai/hybrid-route/route"),
      import("../../apps/web/lib/auth"),
    ]);

    const unauth = await POST(
      new NextRequest("http://localhost:3000/api/ai/hybrid-route", {
        method: "POST",
        body: JSON.stringify({ prompt: "hello" }),
      }),
    );
    assert.equal(unauth.status, 401);

    const token = await signToken({
      sub: "usr_hybrid_test",
      email: "hybrid@nexus.test",
      name: "Hybrid Tester",
      role: "MEMBER",
      orgId: "org_hybrid_test",
      authType: "jwt",
    });

    const okRes = await POST(
      new NextRequest("http://localhost:3000/api/ai/hybrid-route", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          prompt: "Compare caching tradeoffs using email dev@nexus.ai",
          device: { isSnapdragon: true, npuAvailable: false, totalRamMb: 8192, privacyShield: true },
        }),
      }),
    );
    assert.equal(okRes.status, 200);
    const json = (await okRes.json()) as {
      success: boolean;
      data: { recommendedTier: string; redactionCount: number };
    };
    assert.equal(json.success, true);
    assert.equal(json.data.recommendedTier, "hybrid_privacy_shield");
    assert.equal(json.data.redactionCount, 1);
  });
});
