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
}

loadEnvFallback();

describe("NEXUS AI Search & Grounded Research Engine", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let memberToken = "";
  let guestToken = "";
  let apiTokenNoScope = "";
  let apiTokenWithScope = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");
    const se = await import("../../apps/web/lib/search-engine");

    const org = await prisma.organization.create({
      data: { name: `Search Org ${suffix}`, slug: `search-org-${suffix}` },
    });
    orgId = org.id;

    const uMember = await prisma.user.create({
      data: { email: `sr-member-${suffix}@nexus.test`, name: "Search Member", role: "MEMBER", organizationId: orgId },
    });
    const uGuest = await prisma.user.create({
      data: { email: `sr-guest-${suffix}@nexus.test`, name: "Search Guest", role: "GUEST", organizationId: orgId },
    });

    memberToken = await signToken({ sub: uMember.id, email: uMember.email, name: uMember.name, role: "MEMBER", orgId });
    guestToken = await signToken({ sub: uGuest.id, email: uGuest.email, name: uGuest.name, role: "GUEST", orgId });
    apiTokenNoScope = await signToken({
      sub: uMember.id,
      email: uMember.email,
      name: uMember.name,
      role: "MEMBER",
      orgId,
      authType: "api_token",
      scopes: ["memory:read"],
    });
    apiTokenWithScope = await signToken({
      sub: uMember.id,
      email: uMember.email,
      name: uMember.name,
      role: "MEMBER",
      orgId,
      authType: "api_token",
      scopes: ["search:read", "research:read"],
    });

    // Seed workspace project so workspace search finds real PostgreSQL records too
    await prisma.project.create({
      data: {
        name: `LoRaWAN Soil Network ${suffix}`,
        description: "Solar soil moisture array for smallholder farms.",
        organizationId: orgId,
        ownerId: uMember.id,
      },
    });

    // Register custom replaceable external search adapters for deterministic verification
    se.registerExternalSearchProvider("mock_tavily", async () => [
      { title: "Invalid Anchor", url: "#", snippet: "Must be rejected" },
      { title: "Unsafe Link", url: "javascript:void(0)", snippet: "Must be rejected" },
      {
        title: "FAO Drip Irrigation Efficiency Report",
        url: "https://www.fao.org/water/drip-report/?utm_source=newsletter",
        snippet: "Drip irrigation cuts field evaporation losses by 35-45% in arid plots.",
        publishedAt: "2025-10-14",
        score: 0.94,
      },
      {
        title: "FAO Drip Irrigation Efficiency Report",
        url: "https://fao.org/water/drip-report",
        snippet: "Duplicate URL with www stripped.",
        score: 0.7,
      },
      {
        title: "ESP32 Capacitive Soil Sensor Field Notes",
        url: "https://sensors.example.org/esp32-soil",
        snippet: "Capacitive probes lasted 18 months without galvanic drift.",
        publishedAt: "unknown", // missing/non-date should normalize to null, never fabricated
        score: 0.87,
      },
    ]);

    se.registerExternalSearchProvider("mock_timeout", async () => {
      throw new Error("Request aborted due to timeout");
    });

    const originalFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : "";
      // Intercept outbound LLM completion calls if invoked during research test
      if (url.includes("generativelanguage.googleapis.com") || url.includes("api.openai.com")) {
        return new Response(
          JSON.stringify({
            error: { message: "mock offline LLM for extractive fallback check" },
          }),
          { status: 503 },
        );
      }
      return originalFetch(input as RequestInfo, init);
    });
  });

  after(async () => {
    mock.restoreAll();
    const se = await import("../../apps/web/lib/search-engine");
    se.unregisterExternalSearchProvider("mock_tavily");
    se.unregisterExternalSearchProvider("mock_timeout");

    const { prisma } = await import("../../apps/web/lib/prisma");
    await prisma.savedSearch.deleteMany({ where: { organizationId: orgId } });
    await prisma.searchLog.deleteMany({ where: { organizationId: orgId } });
    await prisma.project.deleteMany({ where: { organizationId: orgId } });
    await prisma.securityAuditLog.deleteMany({ where: { organizationId: orgId } });
    await prisma.user.deleteMany({ where: { organizationId: orgId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
  });

  function makeReq(url: string, token: string, method = "POST", body?: unknown): NextRequest {
    return new NextRequest(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  it("enforces permissions, validates queries, deduplicates URLs, rejects invalid URLs, and handles timeouts", async () => {
    const searchRoute = await import("../../apps/web/app/api/search/route");
    const historyRoute = await import("../../apps/web/app/api/search/history/route");
    const savedRoute = await import("../../apps/web/app/api/search/saved/route");

    // 1. Permission enforcement (GUEST & unscoped API tokens denied)
    const guestRes = await searchRoute.POST(
      makeReq("http://localhost:3000/api/search", guestToken, "POST", { query: "drip irrigation" }),
    );
    assert.equal(guestRes.status, 403);

    const noScopeRes = await searchRoute.POST(
      makeReq("http://localhost:3000/api/search", apiTokenNoScope, "POST", { query: "drip irrigation" }),
    );
    assert.equal(noScopeRes.status, 403);

    // 2. Request validation rejects <2 char query
    const badQueryRes = await searchRoute.POST(
      makeReq("http://localhost:3000/api/search", apiTokenWithScope, "POST", { query: " x " }),
    );
    assert.equal(badQueryRes.status, 400);

    // 3. Valid external search normalizes metadata, removes duplicate URLs, and rejects unsafe/broken URLs
    const okRes = await searchRoute.POST(
      makeReq("http://localhost:3000/api/search", apiTokenWithScope, "POST", {
        query: "drip irrigation soil sensor",
        mode: "external",
        provider: "mock_tavily",
      }),
    );
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as {
      data: {
        providerUsed: string;
        duplicatesRemoved: number;
        invalidUrlsRejected: number;
        results: Array<{
          citationIndex: number;
          domain: string;
          publishedAt: string | null;
          metadataMissing: string[];
        }>;
        evidence: Array<{ citationIndex: number; quote: string }>;
      };
    };

    assert.equal(body.data.providerUsed, "mock_tavily");
    assert.equal(body.data.invalidUrlsRejected, 2);
    assert.equal(body.data.duplicatesRemoved, 1);
    assert.equal(body.data.results.length, 2);
    assert.equal(body.data.results[0].domain, "fao.org");
    assert.equal(body.data.results[0].publishedAt, "2025-10-14");
    assert.equal(body.data.results[1].domain, "sensors.example.org");
    assert.equal(body.data.results[1].publishedAt, null);
    assert.ok(body.data.results[1].metadataMissing.includes("publishedAt"));
    assert.equal(body.data.evidence.length, 2);

    // 4. Timeout on strict external mode returns 504 cleanly (zero fabricated URLs)
    const timeoutRes = await searchRoute.POST(
      makeReq("http://localhost:3000/api/search", memberToken, "POST", {
        query: "drip irrigation",
        mode: "external",
        provider: "mock_timeout",
      }),
    );
    assert.equal(timeoutRes.status, 504);

    // 5. Usage log and Saved Queries persisted in PostgreSQL
    const histRes = await historyRoute.GET(makeReq("http://localhost:3000/api/search/history", memberToken, "GET"));
    assert.equal(histRes.status, 200);
    const histBody = (await histRes.json()) as { data: Array<{ query: string; status: string }> };
    assert.ok(histBody.data.some((h) => h.query === "drip irrigation soil sensor" && h.status === "ok"));

    const saveRes = await savedRoute.POST(
      makeReq("http://localhost:3000/api/search/saved", memberToken, "POST", {
        title: "Irrigation Studies",
        query: "drip irrigation soil sensor",
        mode: "external",
      }),
    );
    assert.equal(saveRes.status, 201);
  });

  it("synthesizes source-grounded research separating retrievedFacts, assumptions, modelAnalysis, and traceable citations", async () => {
    const researchRoute = await import("../../apps/web/app/api/research/route");

    const res = await researchRoute.POST(
      makeReq("http://localhost:3000/api/research", apiTokenWithScope, "POST", {
        query: "drip irrigation soil sensor",
        mode: "all",
        provider: "mock_tavily",
        depth: "standard",
      }),
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      data: {
        summary: string;
        retrievedFacts: Array<{ statement: string; citationIndices: number[]; sources: Array<{ url: string }> }>;
        assumptions: string[];
        modelAnalysis: { synthesis: string; analysisMode: string };
        citations: Array<{ citationIndex: number; url: string; domain: string }>;
      };
    };

    const rep = json.data;
    assert.ok(rep.citations.length >= 2);
    assert.ok(rep.retrievedFacts.length >= 1);
    for (const fact of rep.retrievedFacts) {
      assert.ok(fact.citationIndices.length >= 1);
      for (const idx of fact.citationIndices) {
        assert.ok(rep.citations.some((c) => c.citationIndex === idx));
      }
      assert.ok(fact.sources.length >= 1);
    }
    assert.ok(rep.assumptions.some((a) => a.toLowerCase().includes("publication date")));
    assert.ok(rep.modelAnalysis.synthesis.length > 0);
  });
});
