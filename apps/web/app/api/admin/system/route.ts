import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { probeOllamaHealth } from "@/lib/ai/providers/ollama";
import { pingRedis } from "@/lib/redis";
import { processPendingAiJobs } from "@/lib/ai-job-worker";
import { runDueWorkflowSchedules } from "@/lib/workflow-scheduler";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

interface ServiceHealthProbe {
  id: string;
  name: string;
  target: string;
  status: "healthy" | "degraded" | "unavailable";
  latencyMs: number | null;
  detail: string;
}

async function probeHttpService(
  id: string,
  name: string,
  url: string,
  headers?: Record<string, string>,
): Promise<ServiceHealthProbe> {
  const start = Date.now();
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(2_500), cache: "no-store" });
    const latencyMs = Date.now() - start;
    if (res.ok) {
      return { id, name, target: url, status: "healthy", latencyMs, detail: `HTTP ${res.status}` };
    }
    return { id, name, target: url, status: "degraded", latencyMs, detail: `HTTP ${res.status}` };
  } catch (err) {
    return {
      id,
      name,
      target: url,
      status: "unavailable",
      latencyMs: null,
      detail: err instanceof Error ? err.message : "Connection failed",
    };
  }
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const dbStart = Date.now();
  let dbStatus: "healthy" | "unavailable" = "healthy";
  let dbLatencyMs: number | null = null;
  let dbError = "Connected";

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - dbStart;
  } catch (err) {
    dbStatus = "unavailable";
    dbError = err instanceof Error ? err.message : "PostgreSQL error";
  }

  const coreApiUrl = (process.env.CORE_API_URL ?? process.env.API_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
  const aiSvcUrl = (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, "");
  const qdrantUrl = (process.env.QDRANT_URL ?? "http://127.0.0.1:6333").replace(/\/$/, "");
  const qdrantKey = (process.env.QDRANT_API_KEY ?? "").trim();
  const n8nUrl = (process.env.N8N_BASE_URL ?? "http://127.0.0.1:5678").replace(/\/$/, "");

  const [
    coreProbe,
    aiProbe,
    qdrantProbe,
    redisProbe,
    n8nProbe,
    ollamaProbe,
    storageAgg,
    knowledgeDocs,
    indexedDocs,
    totalChunks,
    jobStats,
    ragCount,
  ] = await Promise.all([
    probeHttpService("core-api", "FastAPI Core API", `${coreApiUrl}/v1/health`),
    probeHttpService("ai-service", "AI Orchestration Service", `${aiSvcUrl}/health`),
    probeHttpService(
      "qdrant",
      "Qdrant Vector Database",
      `${qdrantUrl}/collections`,
      qdrantKey ? { "api-key": qdrantKey } : undefined,
    ),
    pingRedis(),
    probeHttpService("n8n", "n8n Workflow Engine", `${n8nUrl}/healthz`),
    probeOllamaHealth(),
    prisma.storageFile.aggregate({
      where: { organizationId: auth.user.orgId, isTrashed: false },
      _count: true,
      _sum: { sizeBytes: true },
    }),
    prisma.knowledgeDocument.count({ where: { organizationId: auth.user.orgId } }),
    prisma.knowledgeDocument.count({ where: { organizationId: auth.user.orgId, status: "INDEXED" } }),
    prisma.knowledgeChunk.count({ where: { organizationId: auth.user.orgId } }),
    prisma.aiProcessingJob.groupBy({
      by: ["status"],
      where: { file: { organizationId: auth.user.orgId } },
      _count: { _all: true },
    }),
    prisma.ragQueryLog.count({ where: { organizationId: auth.user.orgId } }),
  ]);

  const services: ServiceHealthProbe[] = [
    {
      id: "postgres",
      name: "PostgreSQL + Prisma ORM",
      target: "DATABASE_URL (masked)",
      status: dbStatus,
      latencyMs: dbLatencyMs,
      detail: dbError,
    },
    {
      id: "redis",
      name: "Redis Cache & Rate Limiter",
      target: "REDIS_URL (masked)",
      status:
        redisProbe.status === "ready"
          ? "healthy"
          : redisProbe.status === "unconfigured"
            ? "degraded"
            : "unavailable",
      latencyMs: redisProbe.latencyMs,
      detail:
        redisProbe.status === "ready"
          ? "PONG"
          : redisProbe.status === "unconfigured"
            ? "Not configured (using memory fallback)"
            : redisProbe.error ?? "Unreachable",
    },
    coreProbe,
    aiProbe,
    qdrantProbe,
    {
      id: "ollama",
      name: "Ollama Local Runtime",
      target: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
      status: ollamaProbe.available ? "healthy" : "unavailable",
      latencyMs: ollamaProbe.latencyMs,
      detail: ollamaProbe.available
        ? `${ollamaProbe.models.length} local model(s) loaded`
        : ollamaProbe.error || "Not reachable",
    },
    n8nProbe,
  ];

  const storageBytes = Number(storageAgg._sum.sizeBytes ?? 0);
  const jobCounts = Object.fromEntries(jobStats.map((j) => [j.status, j._count._all]));

  return NextResponse.json(
    {
      success: true,
      data: {
        services,
        storage: {
          files: storageAgg._count,
          sizeBytes: storageBytes,
          sizeGb: Number((storageBytes / 1e9).toFixed(4)),
        },
        searchIndex: {
          knowledgeDocs,
          indexedDocs,
          totalChunks,
          ragQueryCount: ragCount,
          qdrantStatus: qdrantProbe.status,
          qdrantLatencyMs: qdrantProbe.latencyMs,
        },
        jobs: {
          completed: jobCounts.COMPLETED ?? 0,
          pending: jobCounts.PENDING ?? 0,
          processing: jobCounts.PROCESSING ?? 0,
          failed: jobCounts.FAILED ?? 0,
        },
        runtime: {
          nodeVersion: process.version,
          uptimeSec: Math.round(process.uptime()),
          envMode: process.env.NODE_ENV ?? "development",
        },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    action?: "process_jobs" | "expire_memories" | "run_due_schedules";
  } | null;

  if (!body?.action) {
    return NextResponse.json({ success: false, error: "action is required" }, { status: 400 });
  }

  let result: Record<string, unknown> = {};
  if (body.action === "process_jobs") {
    result = (await processPendingAiJobs(25, true)) as unknown as Record<string, unknown>;
  } else if (body.action === "expire_memories") {
    const res = await prisma.conversationMemory.deleteMany({
      where: {
        organizationId: auth.user.orgId,
        expiresAt: { lt: new Date() },
      },
    });
    result = { deletedExpiredMemories: res.count };
  } else if (body.action === "run_due_schedules") {
    result = (await runDueWorkflowSchedules({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      wait: false,
    })) as unknown as Record<string, unknown>;
  } else {
    return NextResponse.json({ success: false, error: "Unsupported system action" }, { status: 400 });
  }

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.system_action",
    ipAddress,
    userAgent,
    metadata: { action: body.action, result },
  });

  return NextResponse.json({ success: true, data: result });
}
