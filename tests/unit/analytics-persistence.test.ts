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

describe("NEXUS AI Persistent Analytics & Dashboard", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgA = "";
  let orgB = "";
  let userA1 = "";
  let userA2 = "";
  let tokenA = "";
  let tokenB = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { signToken } = await import("../../apps/web/lib/auth");

    const oA = await prisma.organization.create({
      data: { name: `Analytics Org A ${suffix}`, slug: `analytics-a-${suffix}` },
    });
    const oB = await prisma.organization.create({
      data: { name: `Analytics Org B ${suffix}`, slug: `analytics-b-${suffix}` },
    });
    orgA = oA.id;
    orgB = oB.id;

    const uA1 = await prisma.user.create({
      data: {
        email: `analytics-a1-${suffix}@nexus.test`,
        name: "Analytics Admin A",
        role: "ADMIN",
        emailVerifiedAt: new Date(),
        lastLoginAt: new Date(),
        organizationId: orgA,
      },
    });
    const uA2 = await prisma.user.create({
      data: {
        email: `analytics-a2-${suffix}@nexus.test`,
        name: "Analytics Member A2",
        role: "MEMBER",
        organizationId: orgA,
      },
    });
    const uB = await prisma.user.create({
      data: {
        email: `analytics-b-${suffix}@nexus.test`,
        name: "Analytics Isolated B",
        role: "ADMIN",
        organizationId: orgB,
      },
    });

    userA1 = uA1.id;
    userA2 = uA2.id;
    tokenA = await signToken({ sub: uA1.id, email: uA1.email, name: uA1.name, role: "ADMIN", orgId: orgA });
    tokenB = await signToken({ sub: uB.id, email: uB.email, name: uB.name, role: "ADMIN", orgId: orgB });
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    mock.restoreAll();
    for (const orgId of [orgA, orgB]) {
      if (!orgId) continue;
      await prisma.aiUsageEvent.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.agentExecution.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.ragQueryLog.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.workflowExecution.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.workflow.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.report.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.projectTask.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.project.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.aiProcessingJob.deleteMany({ where: { file: { organizationId: orgId } } }).catch(() => undefined);
      await prisma.knowledgeChunk.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.knowledgeDocument.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.storageFile.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.conversation.deleteMany({ where: { user: { organizationId: orgId } } }).catch(() => undefined);
      await prisma.agent.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.userSession.deleteMany({ where: { user: { organizationId: orgId } } }).catch(() => undefined);
      await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => undefined);
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    await prisma.$disconnect().catch(() => undefined);
  });

  it("rejects unauthenticated requests cleanly", async () => {
    const { GET: analyticsGet } = await import("../../apps/web/app/api/analytics/route");
    const { GET: dashboardGet } = await import("../../apps/web/app/api/dashboard/stats/route");
    const { GET: usageGet } = await import("../../apps/web/app/api/ai/usage/route");

    const r1 = await analyticsGet(new NextRequest("http://localhost:3000/api/analytics"));
    const r2 = await dashboardGet(new NextRequest("http://localhost:3000/api/dashboard/stats"));
    const r3 = await usageGet(new NextRequest("http://localhost:3000/api/ai/usage"));
    assert.equal(r1.status, 401);
    assert.equal(r2.status, 401);
    assert.equal(r3.status, 401);
  });

  it("distinguishes unavailable rate/latency metrics from zero counts on empty orgs", async () => {
    const { GET: analyticsGet } = await import("../../apps/web/app/api/analytics/route");

    const res = await analyticsGet(
      new NextRequest("http://localhost:3000/api/analytics?range=7d", {
        headers: { authorization: `Bearer ${tokenB}` },
      }),
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as {
      success: boolean;
      data: {
        users: { totalUsers: { current: number } };
        ai: {
          requests: { current: number };
          avgLatencyMs: { value: number | null; availability: string };
          errorRatePct: { value: number | null; availability: string };
          avgCostPerRequestUsd: { value: number | null; availability: string };
        };
        workflows: {
          executions: { current: number };
          successRatePct: { value: number | null; availability: string };
        };
        rag: {
          queries: { current: number };
          avgLatencyMs: { value: number | null; availability: string };
        };
      };
    };

    assert.equal(json.data.users.totalUsers.current, 1);
    assert.equal(json.data.ai.requests.current, 0);
    assert.equal(json.data.ai.avgLatencyMs.value, null);
    assert.equal(json.data.ai.avgLatencyMs.availability, "unavailable");
    assert.equal(json.data.ai.errorRatePct.value, null);
    assert.equal(json.data.ai.avgCostPerRequestUsd.value, null);
    assert.equal(json.data.workflows.executions.current, 0);
    assert.equal(json.data.workflows.successRatePct.value, null);
    assert.equal(json.data.workflows.successRatePct.availability, "unavailable");
    assert.equal(json.data.rag.queries.current, 0);
    assert.equal(json.data.rag.avgLatencyMs.value, null);
  });

  it("persists AI usage across cache restarts and reconciles all 15 analytics KPIs against PostgreSQL", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const { chat } = await import("../../apps/web/lib/ai/nexus");
    const { flushUsageWrites, getUsageStore } = await import("../../apps/web/lib/ai/usage");
    const { GET: analyticsGet } = await import("../../apps/web/app/api/analytics/route");
    const { GET: dashboardGet } = await import("../../apps/web/app/api/dashboard/stats/route");
    const { GET: usageGet } = await import("../../apps/web/app/api/ai/usage/route");

    const savedDisabled = process.env.NEXUS_LOCAL_DISABLED;
    delete process.env.NEXUS_LOCAL_DISABLED;

    try {
      mock.method(globalThis, "fetch", async () => {
        return new Response(
          JSON.stringify({
            content: "Analytics probe response",
            model: "nexus-local-llm",
            prompt_tokens: 1000,
            completion_tokens: 500,
            total_tokens: 1500,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

      // Live chat call recorded through nexus.ts -> AiUsageEvent in Postgres
      await chat({
        model: "nexus-local-llm",
        messages: [{ role: "user", content: "Summarize irrigation telemetry" }],
        usageContext: { organizationId: orgA, userId: userA1, source: "chat" },
      });
      await flushUsageWrites();
    } finally {
      mock.restoreAll();
      if (savedDisabled === undefined) delete process.env.NEXUS_LOCAL_DISABLED;
      else process.env.NEXUS_LOCAL_DISABLED = savedDisabled;
    }

    // Add 1 failed event in current 7d window + 1 prior-period event (10 days ago)
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 86_400_000);
    await prisma.aiUsageEvent.createMany({
      data: [
        {
          organizationId: orgA,
          userId: userA2,
          source: "workflow",
          provider: "openai",
          model: "gpt-4o",
          promptTokens: 200,
          completionTokens: 0,
          totalTokens: 200,
          costUsd: 0,
          latencyMs: 420,
          success: false,
          errorMessage: "Simulated timeout",
          createdAt: now,
        },
        {
          organizationId: orgA,
          userId: userA1,
          source: "chat",
          provider: "gemini",
          model: "gemini-2.5-flash",
          promptTokens: 500,
          completionTokens: 100,
          totalTokens: 600,
          costUsd: 0.0001,
          latencyMs: 250,
          success: true,
          createdAt: tenDaysAgo,
        },
      ],
    });

    // Clear in-memory cache completely to simulate service restart!
    getUsageStore().clear();
    assert.equal(getUsageStore().getSummary().length, 0);

    // Seed Projects, Tasks, Reports, Conversations, Workflows, Agents, RAG, Storage & Jobs
    const proj = await prisma.project.create({
      data: { name: "Smart Irrigation Analytics", status: "Active", organizationId: orgA, ownerId: userA1 },
    });
    await prisma.projectTask.createMany({
      data: [
        { title: "Sensor spec", status: "DONE", projectId: proj.id, organizationId: orgA, createdById: userA1 },
        { title: "Valve calibration", status: "TODO", projectId: proj.id, organizationId: orgA, createdById: userA1 },
      ],
    });
    await prisma.report.create({
      data: { title: "Irrigation Brief", projectId: proj.id, organizationId: orgA, authorId: userA1 },
    });

    const conv = await prisma.conversation.create({
      data: { title: "Irrigation Chat", userId: userA1, projectId: proj.id },
    });
    await prisma.message.createMany({
      data: [
        { conversationId: conv.id, role: "user", content: "Check pumps" },
        { conversationId: conv.id, role: "assistant", content: "All pumps nominal", tokensUsed: 120 },
      ],
    });

    const wf = await prisma.workflow.create({
      data: {
        name: "Irrigation Alert DAG",
        description: "Test DAG",
        status: "ACTIVE",
        nodes: [],
        edges: [],
        organizationId: orgA,
        createdById: userA1,
      },
    });
    await prisma.workflowExecution.createMany({
      data: [
        {
          workflowId: wf.id,
          organizationId: orgA,
          triggeredById: userA1,
          status: "COMPLETED",
          durationMs: 1200,
          tokensUsed: 400,
          costUsd: 0.002,
          startedAt: now,
        },
        {
          workflowId: wf.id,
          organizationId: orgA,
          triggeredById: userA1,
          status: "FAILED",
          durationMs: 800,
          tokensUsed: 100,
          costUsd: 0.0005,
          startedAt: now,
        },
      ],
    });

    const ag = await prisma.agent.create({
      data: { name: "Research Bot", description: "RAG researcher", status: "ACTIVE", config: { model: "gemini-2.5-flash" }, organizationId: orgA, createdById: userA1 },
    });
    assert.ok(ag.id);

    await prisma.agentExecution.createMany({
      data: [
        {
          organizationId: orgA,
          userId: userA1,
          agentType: "research",
          agentName: "Research Agent",
          task: "Benchmark drip costs",
          status: "completed",
          success: true,
          modelUsed: "gemini-2.5-flash",
          providerUsed: "gemini",
          tokensUsed: 900,
          costUsd: 0.001,
          durationMs: 640,
        },
        {
          organizationId: orgA,
          userId: userA2,
          agentType: "critic",
          agentName: "Critic Agent",
          task: "Verify claims",
          status: "failed",
          success: false,
          modelUsed: "gpt-4o",
          providerUsed: "openai",
          tokensUsed: 200,
          costUsd: 0,
          durationMs: 360,
          error: "Validation failed",
        },
      ],
    });

    const sf = await prisma.storageFile.create({
      data: {
        name: "drip-spec.txt",
        originalName: "drip-spec.txt",
        mimeType: "text/plain",
        category: "document",
        sizeBytes: BigInt(2048),
        storageUrl: "/tmp/drip-spec.txt",
        checksum: "abc123",
        organizationId: orgA,
        uploadedById: userA1,
      },
    });
    const kDoc = await prisma.knowledgeDocument.create({
      data: {
        title: "Drip Spec",
        mimeType: "text/plain",
        status: "INDEXED",
        chunkCount: 1,
        organizationId: orgA,
        storageFileId: sf.id,
      },
    });
    await prisma.knowledgeChunk.create({
      data: {
        vectorId: `vec-${suffix}`,
        documentId: kDoc.id,
        organizationId: orgA,
        chunkIndex: 0,
        text: "Gravity drip saves 40 percent water.",
        tokenCount: 8,
      },
    });
    await prisma.aiProcessingJob.createMany({
      data: [
        { fileId: sf.id, jobType: "EXTRACT", status: "COMPLETED", startedAt: new Date(now.getTime() - 500), completedAt: now },
        { fileId: sf.id, jobType: "EMBED", status: "FAILED" },
        { fileId: sf.id, jobType: "SUMMARIZE", status: "PENDING" },
      ],
    });
    await prisma.ragQueryLog.createMany({
      data: [
        { organizationId: orgA, userId: userA1, operation: "search", mode: "hybrid", query: "drip", hitCount: 1, latencyMs: 35, status: "ok" },
        { organizationId: orgA, userId: userA1, operation: "qa", mode: "hybrid", query: "water saved", hitCount: 1, grounded: true, latencyMs: 145, status: "ok" },
      ],
    });

    // Query analytics API (7d window) & compare with DB ground truth
    const res7d = await analyticsGet(
      new NextRequest("http://localhost:3000/api/analytics?range=7d", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(res7d.status, 200);
    const body7d = (await res7d.json()) as {
      success: boolean;
      data: {
        users: { totalUsers: { current: number }; activeUsers: { current: number; previous: number | null } };
        projects: { totalProjects: { current: number }; totalTasks: number; completedTasks: number; totalReports: number };
        conversations: { totalConversations: { current: number }; totalMessages: { current: number } };
        ai: {
          requests: { current: number; previous: number | null; deltaPct: number | null };
          successCount: number;
          failureCount: number;
          totalTokens: { current: number };
          errorRatePct: { value: number | null };
          byProvider: Array<{ provider: string; requests: number }>;
          byModel: Array<{ model: string; requests: number }>;
        };
        workflows: {
          executions: { current: number };
          completed: number;
          failed: number;
          successRatePct: { value: number | null };
        };
        agents: {
          deployedAgents: number;
          executions: { current: number };
          successCount: number;
          failedCount: number;
          errorRatePct: { value: number | null };
        };
        rag: {
          queries: { current: number };
          indexedDocs: number;
          totalChunks: number;
          groundedQaRatePct: { value: number | null };
        };
        documentJobs: {
          totalJobs: { current: number };
          completed: number;
          failed: number;
          pending: number;
        };
        pricingAssumptions: { models: Array<{ modelId: string }> };
        timeSeries: Array<{ bucket: string; aiRequests: number }>;
      };
    };

    const d = body7d.data;
    assert.equal(d.users.totalUsers.current, 2);
    assert.equal(d.users.activeUsers.current, 2);
    assert.equal(d.projects.totalProjects.current, 1);
    assert.equal(d.projects.totalTasks, 2);
    assert.equal(d.projects.completedTasks, 1);
    assert.equal(d.projects.totalReports, 1);
    assert.equal(d.conversations.totalConversations.current, 1);
    assert.equal(d.conversations.totalMessages.current, 2);

    // Survived restart (in-memory store was cleared): 2 AI requests in 7d, 1 in prior 7d -> +100% delta!
    assert.equal(d.ai.requests.current, 2);
    assert.equal(d.ai.requests.previous, 1);
    assert.equal(d.ai.requests.deltaPct, 100);
    assert.equal(d.ai.successCount, 1);
    assert.equal(d.ai.failureCount, 1);
    assert.equal(d.ai.totalTokens.current, 1700);
    assert.equal(d.ai.errorRatePct.value, 50);
    assert.equal(d.ai.byProvider.length, 2);
    assert.equal(d.ai.byModel.length, 2);

    // Workflows
    assert.equal(d.workflows.executions.current, 2);
    assert.equal(d.workflows.completed, 1);
    assert.equal(d.workflows.failed, 1);
    assert.equal(d.workflows.successRatePct.value, 50);

    // Agents
    assert.equal(d.agents.deployedAgents, 1);
    assert.equal(d.agents.executions.current, 2);
    assert.equal(d.agents.successCount, 1);
    assert.equal(d.agents.failedCount, 1);
    assert.equal(d.agents.errorRatePct.value, 50);

    // RAG & Doc jobs
    assert.equal(d.rag.queries.current, 2);
    assert.equal(d.rag.indexedDocs, 1);
    assert.equal(d.rag.totalChunks, 1);
    assert.equal(d.rag.groundedQaRatePct.value, 100);
    assert.equal(d.documentJobs.totalJobs.current, 3);
    assert.equal(d.documentJobs.completed, 1);
    assert.equal(d.documentJobs.failed, 1);
    assert.equal(d.documentJobs.pending, 1);
    assert.ok(d.pricingAssumptions.models.length >= 1);
    assert.ok(d.timeSeries.some((t) => t.aiRequests === 2));

    // Verify /api/ai/usage survives restart cleanly too
    const usageRes = await usageGet(
      new NextRequest("http://localhost:3000/api/ai/usage?range=30d", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(usageRes.status, 200);
    const usageJson = (await usageRes.json()) as {
      totals: { requests: number; totalTokens: number };
      pricingAssumptions: unknown[];
    };
    // 30d includes all 3 AI events (2 current + 1 from 10 days ago = 2300 tokens)
    assert.equal(usageJson.totals.requests, 3);
    assert.equal(usageJson.totals.totalTokens, 2300);
    assert.ok(usageJson.pricingAssumptions.length >= 1);

    // Verify /api/dashboard/stats Bearer support & parity
    const dashRes = await dashboardGet(
      new NextRequest("http://localhost:3000/api/dashboard/stats?range=7d", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(dashRes.status, 200);
    const dashJson = (await dashRes.json()) as {
      data: { totalConversations: number; analytics: { ai: { requests: { current: number } } } };
    };
    assert.equal(dashJson.data.totalConversations, 1);
    assert.equal(dashJson.data.analytics.ai.requests.current, 2);

    // Verify CSV export endpoint
    const csvRes = await analyticsGet(
      new NextRequest("http://localhost:3000/api/analytics?range=7d&format=csv", {
        headers: { authorization: `Bearer ${tokenA}` },
      }),
    );
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get("content-type")?.includes("text/csv"));
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("AI Requests,2,1,100%"));
  });
});
