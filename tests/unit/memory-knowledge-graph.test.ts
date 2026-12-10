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

describe("NEXUS AI Persistent Memory & Knowledge Graph (Isolation, Policies, Vectors & Stats)", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgA = "";
  let orgB = "";
  let userOwnerId = "";
  let userViewerId = "";
  let tokenOwner = "";
  let tokenViewer = "";
  let tokenOrgB = "";
  let projectId = "";

  const qdrantCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const indexedVectors = new Map<string, { text: string; metadata: Record<string, unknown> }>();

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const oA = await prisma.organization.create({
      data: { name: `MKG Org A ${suffix}`, slug: `mkg-org-a-${suffix}` },
    });
    const oB = await prisma.organization.create({
      data: { name: `MKG Org B ${suffix}`, slug: `mkg-org-b-${suffix}` },
    });
    orgA = oA.id;
    orgB = oB.id;

    const uOwner = await prisma.user.create({
      data: { email: `mkg-owner-${suffix}@nexus.test`, name: "Owner A", role: "MEMBER", organizationId: orgA },
    });
    const uViewer = await prisma.user.create({
      data: { email: `mkg-viewer-${suffix}@nexus.test`, name: "Viewer A", role: "MEMBER", organizationId: orgA },
    });
    const uOther = await prisma.user.create({
      data: { email: `mkg-other-${suffix}@nexus.test`, name: "Other B", role: "MEMBER", organizationId: orgB },
    });

    userOwnerId = uOwner.id;
    userViewerId = uViewer.id;

    tokenOwner = await signToken({ sub: uOwner.id, email: uOwner.email, name: uOwner.name, role: "MEMBER", orgId: orgA });
    tokenViewer = await signToken({ sub: uViewer.id, email: uViewer.email, name: uViewer.name, role: "MEMBER", orgId: orgA });
    tokenOrgB = await signToken({ sub: uOther.id, email: uOther.email, name: uOther.name, role: "MEMBER", orgId: orgB });

    const originalFetch = globalThis.fetch;
    mock.method(globalThis, "fetch", async (input: unknown, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : "";
      if (url.includes("/api/v1/vector-search/")) {
        const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        qdrantCalls.push({ url, body: parsed });

        if (url.endsWith("/index")) {
          const docs = (parsed.documents as string[]) ?? [];
          const ids = (parsed.ids as string[]) ?? [];
          const metas = (parsed.metadata as Array<Record<string, unknown>>) ?? [];
          ids.forEach((id, i) => {
            indexedVectors.set(id, { text: docs[i] ?? "", metadata: metas[i] ?? {} });
          });
          return new Response(JSON.stringify({ indexed: ids.length, model_used: "mock-embed" }), { status: 200 });
        }

        if (url.endsWith("/delete")) {
          const ids = (parsed.ids as string[]) ?? [];
          ids.forEach((id) => indexedVectors.delete(id));
          return new Response(JSON.stringify({ deleted: ids.length }), { status: 200 });
        }

        if (url.endsWith("/hybrid-search")) {
          const q = String(parsed.query ?? "").toLowerCase();
          const hits = Array.from(indexedVectors.entries())
            .filter(([, v]) => v.text.toLowerCase().includes(q.split(" ")[0] ?? ""))
            .map(([id, v]) => ({ id, score: 0.92, text: v.text, metadata: v.metadata }));
          return new Response(JSON.stringify({ hits }), { status: 200 });
        }
      }
      return originalFetch(input as RequestInfo, init);
    });
  });

  after(async () => {
    mock.restoreAll();
    const { prisma } = await import("../../apps/web/lib/prisma");
    await prisma.knowledgeRelationship.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.knowledgeEntity.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.conversationMemory.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.memoryPolicy.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.projectMember.deleteMany({ where: { project: { organizationId: { in: [orgA, orgB] } } } });
    await prisma.project.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.user.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } });
    await prisma.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
    await prisma.$disconnect();
  });

  function makeReq(url: string, token: string, method = "GET", body?: unknown): NextRequest {
    return new NextRequest(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  it("enforces project permissions, approval gating, TTL expiration, policy toggle, and vector deletion", async () => {
    const projectsRoute = await import("../../apps/web/app/api/projects/route");
    const projectIdRoute = await import("../../apps/web/app/api/projects/[id]/route");
    const memoryRoute = await import("../../apps/web/app/api/memory/route");
    const memorySearchRoute = await import("../../apps/web/app/api/memory/search/route");
    const memoryPolicyRoute = await import("../../apps/web/app/api/memory/policy/route");
    const { prisma } = await import("../../apps/web/lib/prisma");

    // 1. Create a persistent PostgreSQL Project and add Viewer with VIEWER role
    const createProjRes = await projectsRoute.POST(
      makeReq("http://localhost:3000/api/projects", tokenOwner, "POST", {
        name: `Irrigation Core ${suffix}`,
        description: "Low-cost smart irrigation design",
      }),
    );
    assert.equal(createProjRes.status, 201);
    const projJson = (await createProjRes.json()) as { data: { id: string } };
    projectId = projJson.data.id;

    const addViewerRes = await projectIdRoute.PATCH(
      makeReq(`http://localhost:3000/api/projects/${projectId}`, tokenOwner, "PATCH", {
        addMemberEmail: `mkg-viewer-${suffix}@nexus.test`,
        memberRole: "VIEWER",
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    assert.equal(addViewerRes.status, 200);

    // 2. Owner creates a project memory
    const projMemRes = await memoryRoute.POST(
      makeReq("http://localhost:3000/api/memory", tokenOwner, "POST", {
        content: "Soil moisture threshold is calibrated to 28% volumetric water content.",
        scope: "project",
        projectId,
        importance: 9,
      }),
    );
    assert.equal(projMemRes.status, 201);
    const projMemId = ((await projMemRes.json()) as { data: { id: string } }).data.id;

    // 3. Viewer can READ project memory, but CANNOT write or delete project memory
    const viewerRead = await memoryRoute.GET(
      makeReq(`http://localhost:3000/api/memory?projectId=${projectId}`, tokenViewer),
    );
    assert.equal(viewerRead.status, 200);
    const viewerItems = ((await viewerRead.json()) as { data: Array<{ id: string }> }).data;
    assert.ok(viewerItems.some((m) => m.id === projMemId));

    const viewerWrite = await memoryRoute.POST(
      makeReq("http://localhost:3000/api/memory", tokenViewer, "POST", {
        content: "Unauthorized viewer override",
        scope: "project",
        projectId,
      }),
    );
    assert.equal(viewerWrite.status, 403);

    // 4. Org B user is completely denied from reading Org A's project memory
    const crossOrgRead = await memoryRoute.GET(
      makeReq(`http://localhost:3000/api/memory?projectId=${projectId}`, tokenOrgB),
    );
    assert.equal(crossOrgRead.status, 404);

    // 5. Suggested long-term memory stays unapproved until user explicitly approves it
    const suggestedRes = await memoryRoute.POST(
      makeReq("http://localhost:3000/api/memory", tokenOwner, "POST", {
        content: "Always export telemetry reports in solar-friendly CSV batches.",
        scope: "long_term",
        isSuggested: true,
        importance: 8,
      }),
    );
    assert.equal(suggestedRes.status, 201);
    const suggestedData = ((await suggestedRes.json()) as { data: { id: string; approved: boolean } }).data;
    assert.equal(suggestedData.approved, false);

    // Before approval: semantic search does NOT surface unapproved facts
    const searchBefore = await memorySearchRoute.POST(
      makeReq("http://localhost:3000/api/memory/search", tokenOwner, "POST", {
        query: "solar-friendly CSV telemetry",
      }),
    );
    const hitsBefore = ((await searchBefore.json()) as { data: Array<{ id: string }> }).data;
    assert.ok(!hitsBefore.some((h) => h.id === suggestedData.id));

    // Approve via PATCH
    const approveRes = await memoryRoute.PATCH(
      makeReq("http://localhost:3000/api/memory", tokenOwner, "PATCH", {
        id: suggestedData.id,
        approved: true,
      }),
    );
    assert.equal(approveRes.status, 200);

    const searchAfter = await memorySearchRoute.POST(
      makeReq("http://localhost:3000/api/memory/search", tokenOwner, "POST", {
        query: "solar-friendly CSV telemetry",
      }),
    );
    const hitsAfter = ((await searchAfter.json()) as { data: Array<{ id: string }> }).data;
    assert.ok(hitsAfter.some((h) => h.id === suggestedData.id));

    // 6. TTL expiration automatically prunes expired working memories
    const ttlRes = await memoryRoute.POST(
      makeReq("http://localhost:3000/api/memory", tokenOwner, "POST", {
        content: "Ephemeral working note slated for expiry",
        scope: "working",
        ttlHours: 1,
      }),
    );
    const ttlId = ((await ttlRes.json()) as { data: { id: string } }).data.id;
    await prisma.conversationMemory.update({
      where: { id: ttlId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const listAfterExpiry = await memoryRoute.GET(
      makeReq("http://localhost:3000/api/memory?scope=working", tokenOwner),
    );
    const workingItems = ((await listAfterExpiry.json()) as { data: Array<{ id: string }> }).data;
    assert.ok(!workingItems.some((m) => m.id === ttlId));

    // 7. Disabling memory via policy blocks creation & returns [] from search
    const disablePolicyRes = await memoryPolicyRoute.PUT(
      makeReq("http://localhost:3000/api/memory/policy", tokenOwner, "PUT", {
        memoryEnabled: false,
      }),
    );
    assert.equal(disablePolicyRes.status, 200);

    const blockedCreate = await memoryRoute.POST(
      makeReq("http://localhost:3000/api/memory", tokenOwner, "POST", {
        content: "Should be blocked",
        scope: "conversation",
      }),
    );
    assert.equal(blockedCreate.status, 403);

    const disabledSearch = await memorySearchRoute.POST(
      makeReq("http://localhost:3000/api/memory/search", tokenOwner, "POST", {
        query: "moisture threshold",
      }),
    );
    assert.deepEqual(((await disabledSearch.json()) as { data: unknown[] }).data, []);

    // Re-enable policy then test memory deletion & Qdrant vector cleanup
    await memoryPolicyRoute.PUT(
      makeReq("http://localhost:3000/api/memory/policy", tokenOwner, "PUT", {
        memoryEnabled: true,
      }),
    );
    const delCallsBefore = qdrantCalls.filter((c) => c.url.endsWith("/delete")).length;
    const delRes = await memoryRoute.DELETE(
      makeReq(`http://localhost:3000/api/memory?id=${suggestedData.id}`, tokenOwner, "DELETE"),
    );
    assert.equal(delRes.status, 200);
    const delCallsAfter = qdrantCalls.filter((c) => c.url.endsWith("/delete")).length;
    assert.ok(delCallsAfter > delCallsBefore);
    assert.ok(userOwnerId && userViewerId);
  });

  it("persists deduplicated KG entities, multi-hop traversal, org isolation, and accurate DB statistics", async () => {
    const entRoute = await import("../../apps/web/app/api/knowledge-graph/entities/route");
    const relRoute = await import("../../apps/web/app/api/knowledge-graph/relationships/route");
    const statsRoute = await import("../../apps/web/app/api/knowledge-graph/stats/route");
    const neighborsRoute = await import("../../apps/web/app/api/knowledge-graph/entities/[id]/neighbors/route");

    const e1 = await entRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/entities", tokenOwner, "POST", {
        label: "ESP32 Soil Sensor",
        category: "hardware",
        attributes: { powerMw: 45 },
        source: "bom.csv",
        confidence: 0.85,
      }),
    );
    assert.equal(e1.status, 201);
    const id1 = ((await e1.json()) as { data: { id: string } }).data.id;

    // Duplicate label/category should merge attributes and return deduplicated: true
    const e1Dup = await entRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/entities", tokenOwner, "POST", {
        label: "  esp32  soil sensor ",
        category: "hardware",
        attributes: { protocol: "LoRa" },
        source: "architecture.md",
        confidence: 0.94,
      }),
    );
    assert.equal(e1Dup.status, 200);
    const dupBody = (await e1Dup.json()) as {
      deduplicated: boolean;
      data: { id: string; confidence: number; attributes: Record<string, unknown> };
    };
    assert.equal(dupBody.deduplicated, true);
    assert.equal(dupBody.data.id, id1);
    assert.equal(dupBody.data.attributes.powerMw, 45);
    assert.equal(dupBody.data.attributes.protocol, "LoRa");

    const e2 = await entRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/entities", tokenOwner, "POST", {
        label: "LoRaWAN Gateway",
        category: "hardware",
        source: "architecture.md",
      }),
    );
    const id2 = ((await e2.json()) as { data: { id: string } }).data.id;

    const e3 = await entRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/entities", tokenOwner, "POST", {
        label: "Pump Controller",
        category: "actuator",
        source: "architecture.md",
      }),
    );
    const id3 = ((await e3.json()) as { data: { id: string } }).data.id;

    // Connect e1 -> e2 -> e3
    const r1 = await relRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/relationships", tokenOwner, "POST", {
        subjectId: id1,
        predicate: "transmits_to",
        objectId: id2,
        source: "architecture.md",
      }),
    );
    assert.equal(r1.status, 201);

    const r2 = await relRoute.POST(
      makeReq("http://localhost:3000/api/knowledge-graph/relationships", tokenOwner, "POST", {
        subjectId: id2,
        predicate: "triggers",
        objectId: id3,
        source: "architecture.md",
      }),
    );
    assert.equal(r2.status, 201);

    // 2-hop neighbor traversal reaches Pump Controller from ESP32 Soil Sensor
    const travRes = await neighborsRoute.GET(
      makeReq(`http://localhost:3000/api/knowledge-graph/entities/${id1}/neighbors?depth=2`, tokenOwner),
      { params: Promise.resolve({ id: id1 }) },
    );
    assert.equal(travRes.status, 200);
    const travData = ((await travRes.json()) as { data: { neighbors: Array<{ hop: number; entity: { id: string } }> } }).data;
    assert.ok(travData.neighbors.some((n) => n.hop === 2 && n.entity.id === id3));

    // Real DB graph stats match exact counts (3 entities, 2 relationships, 2 categories)
    const statsRes = await statsRoute.GET(makeReq("http://localhost:3000/api/knowledge-graph/stats", tokenOwner));
    const stats = ((await statsRes.json()) as {
      data: { totalEntities: number; totalRelationships: number; categoriesCount: number };
    }).data;
    assert.equal(stats.totalEntities, 3);
    assert.equal(stats.totalRelationships, 2);
    assert.equal(stats.categoriesCount, 2);

    // Org B sees zero of Org A's stats or traversal
    const statsOrgBRes = await statsRoute.GET(makeReq("http://localhost:3000/api/knowledge-graph/stats", tokenOrgB));
    const statsOrgB = ((await statsOrgBRes.json()) as {
      data: { totalEntities: number; totalRelationships: number };
    }).data;
    assert.equal(statsOrgB.totalEntities, 0);
    assert.equal(statsOrgB.totalRelationships, 0);
  });
});
