import { prisma } from "@/lib/prisma";
import { processPendingAiJobs } from "@/lib/ai-job-worker";
import { runDueWorkflowSchedules } from "@/lib/workflow-scheduler";
import {
  cleanupAbandonedWorkflowExecutions,
  recoverInterruptedWorkflowExecutions,
  startWorkflowExecution,
} from "@/lib/workflow-engine";
import { pruneExpiredMemories } from "@/lib/memory-service";

export type BackgroundJobHandler = (payload: Record<string, unknown>, job: {
  id: string;
  organizationId: string | null;
  userId: string | null;
  attempts: number;
  maxAttempts: number;
}) => Promise<Record<string, unknown> | void>;

declare global {
  // eslint-disable-next-line no-var
  var _nexusBgQueueTimer: ReturnType<typeof setInterval> | undefined;
  // eslint-disable-next-line no-var
  var _nexusBgQueueRunning: boolean | undefined;
  // eslint-disable-next-line no-var
  var _nexusBgJobHandlers: Map<string, BackgroundJobHandler> | undefined;
}

function getHandlerRegistry(): Map<string, BackgroundJobHandler> {
  if (!globalThis._nexusBgJobHandlers) {
    const map = new Map<string, BackgroundJobHandler>();

    map.set("document_pipeline_drain", async (payload) => {
      const limit = typeof payload.limit === "number" ? payload.limit : 25;
      const includeRetryWait = payload.includeRetryWait === true;
      const summary = await processPendingAiJobs(limit, includeRetryWait);
      return summary as unknown as Record<string, unknown>;
    });

    map.set("workflow_execute", async (payload, job) => {
      const workflowId = String(payload.workflowId ?? "");
      const orgId = String(payload.organizationId ?? job.organizationId ?? "");
      const userId = String(payload.userId ?? job.userId ?? "");
      if (!workflowId || !orgId || !userId) {
        throw new Error("workflow_execute job requires workflowId, organizationId, and userId.");
      }
      const exec = await startWorkflowExecution({
        workflowId,
        organizationId: orgId,
        userId,
        input:
          payload.input && typeof payload.input === "object"
            ? (payload.input as Record<string, unknown>)
            : {},
        triggerType: String(payload.triggerType ?? "background"),
        wait: true,
      });
      if (!exec) throw new Error("Workflow execution returned empty.");
      return { executionId: exec.id, status: exec.status };
    });

    map.set("workflow_schedule_sweep", async (payload) => {
      const now = new Date();
      const orgFilter =
        typeof payload.organizationId === "string" && payload.organizationId.trim().length > 0
          ? { organizationId: payload.organizationId.trim() }
          : {};
      const due = await prisma.workflowSchedule.findMany({
        where: { ...orgFilter, enabled: true, nextRunAt: { lte: now } },
        select: { id: true, organizationId: true, createdById: true },
        take: 25,
      });
      let triggered = 0;
      for (const s of due) {
        const res = await runDueWorkflowSchedules({
          organizationId: s.organizationId,
          userId: s.createdById,
          scheduleId: s.id,
          wait: true,
        });
        triggered += res.length;
      }
      return { dueChecked: due.length, triggered };
    });

    map.set("memory_expire_sweep", async (payload, job) => {
      const explicitOrg =
        typeof payload.organizationId === "string" && payload.organizationId.trim().length > 0
          ? payload.organizationId.trim()
          : job.organizationId;
      if (explicitOrg) {
        const purged = await pruneExpiredMemories({ organizationId: explicitOrg });
        return { purged };
      }
      const orgRows = await prisma.conversationMemory.findMany({
        where: { expiresAt: { lte: new Date() }, organizationId: { not: null } },
        distinct: ["organizationId"],
        select: { organizationId: true },
        take: 25,
      });
      let totalPurged = 0;
      for (const row of orgRows) {
        if (row.organizationId) {
          totalPurged += await pruneExpiredMemories({ organizationId: row.organizationId });
        }
      }
      return { purged: totalPurged };
    });

    map.set("workflow_recovery_sweep", async (payload) => {
      const staleAfterMs = typeof payload.staleAfterMs === "number" ? payload.staleAfterMs : 5 * 60_000;
      const abandonedAfterMs =
        typeof payload.abandonedAfterMs === "number" ? payload.abandonedAfterMs : 60 * 60_000;
      const orgId = typeof payload.organizationId === "string" ? payload.organizationId : undefined;
      const abandoned = await cleanupAbandonedWorkflowExecutions({
        organizationId: orgId,
        abandonedAfterMs,
      });
      const recovered = await recoverInterruptedWorkflowExecutions({
        organizationId: orgId,
        staleAfterMs,
        resume: payload.resume === true,
        wait: payload.wait === true,
      });
      return { abandoned, recovered };
    });

    globalThis._nexusBgJobHandlers = map;
  }
  return globalThis._nexusBgJobHandlers;
}

export function registerBackgroundJobHandler(jobType: string, handler: BackgroundJobHandler): void {
  getHandlerRegistry().set(jobType, handler);
}

export async function enqueueBackgroundJob(params: {
  organizationId?: string | null;
  userId?: string | null;
  jobType: string;
  payload?: Record<string, unknown>;
  runAt?: Date;
  maxAttempts?: number;
  priority?: number;
  idempotencyKey?: string;
}) {
  if (params.idempotencyKey) {
    const existing = await prisma.backgroundJob.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });
    if (existing) {
      return { job: existing, deduplicated: true };
    }
  }

  try {
    const job = await prisma.backgroundJob.create({
      data: {
        organizationId: params.organizationId ?? null,
        userId: params.userId ?? null,
        jobType: params.jobType,
        payload: (params.payload ?? {}) as object,
        runAt: params.runAt ?? new Date(),
        maxAttempts: Math.max(1, Math.min(10, params.maxAttempts ?? 3)),
        priority: params.priority ?? 5,
        idempotencyKey: params.idempotencyKey ?? null,
      },
    });
    return { job, deduplicated: false };
  } catch (err) {
    if (params.idempotencyKey) {
      const raceExisting = await prisma.backgroundJob.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
      if (raceExisting) {
        return { job: raceExisting, deduplicated: true };
      }
    }
    throw err;
  }
}

export interface BackgroundRunSummary {
  processed: number;
  completed: number;
  retried: number;
  failed: number;
}

export async function claimAndRunBackgroundJobs(
  limit = 20,
  includeRetryWait = false,
  organizationId?: string,
): Promise<BackgroundRunSummary> {
  const now = new Date();
  const candidates = await prisma.backgroundJob.findMany({
    where: {
      status: "PENDING",
      runAt: { lte: now },
      ...(organizationId ? { organizationId } : {}),
      ...(includeRetryWait ? {} : { OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] }),
    },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
    take: limit,
    select: { id: true },
  });

  const registry = getHandlerRegistry();
  const summary: BackgroundRunSummary = { processed: 0, completed: 0, retried: 0, failed: 0 };

  for (const cand of candidates) {
    const claimed = await prisma.backgroundJob.updateMany({
      where: { id: cand.id, status: "PENDING" },
      data: { status: "PROCESSING", startedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count === 0) continue;

    const job = await prisma.backgroundJob.findUnique({ where: { id: cand.id } });
    if (!job) continue;

    summary.processed++;
    const handler = registry.get(job.jobType);

    try {
      if (!handler) {
        throw new Error(`No background worker handler registered for jobType="${job.jobType}".`);
      }
      const payload =
        job.payload && typeof job.payload === "object" && !Array.isArray(job.payload)
          ? (job.payload as Record<string, unknown>)
          : {};
      const result = await handler(payload, {
        id: job.id,
        organizationId: job.organizationId,
        userId: job.userId,
        attempts: job.attempts,
        maxAttempts: job.maxAttempts,
      });

      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          nextRetryAt: null,
          errorMessage: null,
          result: (result ?? { ok: true }) as object,
        },
      });
      summary.completed++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const canRetry = job.attempts < job.maxAttempts;
      if (canRetry) {
        const backoffMs = Math.min(60_000, 1500 * Math.pow(2, Math.max(0, job.attempts - 1)));
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: "PENDING",
            nextRetryAt: new Date(Date.now() + backoffMs),
            errorMessage: `Attempt ${job.attempts}/${job.maxAttempts} failed: ${msg}`,
          },
        });
        summary.retried++;
      } else {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: "FAILED",
            completedAt: new Date(),
            nextRetryAt: null,
            errorMessage: msg,
          },
        });
        summary.failed++;
      }
    }
  }

  return summary;
}

export async function retryBackgroundJob(jobId: string, organizationId?: string) {
  const existing = await prisma.backgroundJob.findFirst({
    where: { id: jobId, ...(organizationId ? { organizationId } : {}) },
  });
  if (!existing) return null;

  await prisma.backgroundJob.update({
    where: { id: existing.id },
    data: {
      status: "PENDING",
      attempts: 0,
      nextRetryAt: null,
      errorMessage: null,
      completedAt: null,
      runAt: new Date(),
    },
  });
  return claimAndRunBackgroundJobs(5, true, existing.organizationId ?? undefined);
}

export async function getJobQueueSnapshot(organizationId: string) {
  const [aiJobs, bgJobs, aiStats, bgStats, activeSchedules] = await Promise.all([
    prisma.aiProcessingJob.findMany({
      where: { file: { organizationId } },
      include: { file: { select: { id: true, name: true, mimeType: true, virusScanStatus: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.backgroundJob.findMany({
      where: { OR: [{ organizationId }, { organizationId: null }] },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.aiProcessingJob.groupBy({
      by: ["status"],
      where: { file: { organizationId } },
      _count: { _all: true },
    }),
    prisma.backgroundJob.groupBy({
      by: ["status"],
      where: { OR: [{ organizationId }, { organizationId: null }] },
      _count: { _all: true },
    }),
    prisma.workflowSchedule.count({
      where: { organizationId, enabled: true },
    }),
  ]);

  const counts = { PENDING: 0, PROCESSING: 0, COMPLETED: 0, FAILED: 0 };
  for (const row of [...aiStats, ...bgStats]) {
    counts[row.status] = (counts[row.status] ?? 0) + row._count._all;
  }

  return {
    counts: {
      pending: counts.PENDING,
      processing: counts.PROCESSING,
      completed: counts.COMPLETED,
      failed: counts.FAILED,
    },
    activeSchedules,
    aiJobs: aiJobs.map((j) => ({
      id: j.id,
      kind: "document" as const,
      jobType: j.jobType,
      status: j.status,
      progress: j.progress,
      attempts: j.attempts,
      maxAttempts: j.maxAttempts,
      errorMessage: j.errorMessage,
      nextRetryAt: j.nextRetryAt?.toISOString() ?? null,
      fileId: j.fileId,
      fileName: j.file.name,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt?.toISOString() ?? null,
    })),
    backgroundJobs: bgJobs.map((b) => ({
      id: b.id,
      kind: "background" as const,
      jobType: b.jobType,
      status: b.status,
      attempts: b.attempts,
      maxAttempts: b.maxAttempts,
      errorMessage: b.errorMessage,
      nextRetryAt: b.nextRetryAt?.toISOString() ?? null,
      idempotencyKey: b.idempotencyKey,
      runAt: b.runAt.toISOString(),
      createdAt: b.createdAt.toISOString(),
      completedAt: b.completedAt?.toISOString() ?? null,
    })),
  };
}

export function schedulePlatformWorkers(): void {
  if (process.env.DISABLE_BG_JOB_WORKER === "1") return;

  const sweep = async () => {
    if (globalThis._nexusBgQueueRunning) return;
    globalThis._nexusBgQueueRunning = true;
    try {
      await claimAndRunBackgroundJobs(15);
      await processPendingAiJobs(10);

      const due = await prisma.workflowSchedule.findMany({
        where: { enabled: true, nextRunAt: { lte: new Date() } },
        select: { id: true, organizationId: true, createdById: true },
        take: 10,
      });
      for (const s of due) {
        await runDueWorkflowSchedules({
          organizationId: s.organizationId,
          userId: s.createdById,
          scheduleId: s.id,
          wait: false,
        }).catch(() => {});
      }
    } catch (err) {
      console.error("[background-worker] Sweep failed:", err);
    } finally {
      globalThis._nexusBgQueueRunning = false;
    }
  };

  if (!globalThis._nexusBgQueueTimer) {
    const timer = setInterval(() => {
      void sweep();
    }, 30_000);
    if (typeof timer.unref === "function") timer.unref();
    globalThis._nexusBgQueueTimer = timer;
  }
}
