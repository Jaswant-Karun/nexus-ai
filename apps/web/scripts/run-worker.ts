import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import crypto from "node:crypto";

for (const envPath of [
  path.resolve(__dirname, "../../../.env"),
  path.resolve(__dirname, "../../../.env.local"),
  path.resolve(__dirname, "../.env"),
  path.resolve(__dirname, "../.env.local"),
]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}
import { processPendingAiJobs } from "../lib/ai-job-worker";
import { claimAndRunBackgroundJobs } from "../lib/background-worker";
import { captureServerError } from "../lib/error-monitoring";
import { closePrismaConnections, prisma } from "../lib/prisma";
import { acquireRedisLock } from "../lib/redis";
import { runDueWorkflowSchedules } from "../lib/workflow-scheduler";

const POLL_INTERVAL_MS = Math.max(
  5000,
  Number.parseInt(process.env.WORKER_POLL_INTERVAL_MS ?? "15000", 10) || 15_000,
);
const RUN_ONCE = process.argv.includes("--once");
const WORKER_ID = `nexus-worker-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;

let shuttingDown = false;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSweep = false;

async function runSweep(): Promise<void> {
  if (inFlightSweep || shuttingDown) return;
  inFlightSweep = true;

  try {
    const acquired = await acquireRedisLock("nx:lock:worker-sweep", WORKER_ID, 25);
    if (!acquired) return;

    const bgSummary = await claimAndRunBackgroundJobs(25);
    const aiSummary = await processPendingAiJobs(20);

    const dueSchedules = await prisma.workflowSchedule.findMany({
      where: { enabled: true, nextRunAt: { lte: new Date() } },
      select: { id: true, organizationId: true, createdById: true },
      take: 15,
    });

    let schedulesTriggered = 0;
    for (const s of dueSchedules) {
      const res = await runDueWorkflowSchedules({
        organizationId: s.organizationId,
        userId: s.createdById,
        scheduleId: s.id,
        wait: false,
      }).catch((err) => {
        void captureServerError(err, {
          source: "worker.schedule_runner",
          orgId: s.organizationId,
          userId: s.createdById,
          extra: { scheduleId: s.id },
        });
        return [];
      });
      schedulesTriggered += res.length;
    }

    if (
      bgSummary.processed > 0 ||
      aiSummary.processed > 0 ||
      schedulesTriggered > 0
    ) {
      console.log(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: "INFO",
          service: "nexus-worker",
          event: "worker.sweep",
          worker_id: WORKER_ID,
          background_jobs: bgSummary,
          ai_jobs: aiSummary,
          schedules_triggered: schedulesTriggered,
        }),
      );
    }
  } catch (err) {
    await captureServerError(err, {
      source: "worker.sweep",
      extra: { workerId: WORKER_ID },
    });
  } finally {
    inFlightSweep = false;
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "INFO",
      service: "nexus-worker",
      event: "worker.stopping",
      signal,
      worker_id: WORKER_ID,
    }),
  );
  if (activeTimer) clearTimeout(activeTimer);
  while (inFlightSweep) {
    await new Promise((r) => setTimeout(r, 150));
  }
  await closePrismaConnections();
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

async function main(): Promise<void> {
  console.log(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "INFO",
      service: "nexus-worker",
      event: "worker.started",
      worker_id: WORKER_ID,
      poll_interval_ms: POLL_INTERVAL_MS,
      run_once: RUN_ONCE,
    }),
  );

  await runSweep();
  if (RUN_ONCE) {
    await closePrismaConnections();
    return;
  }

  const scheduleNext = () => {
    if (shuttingDown) return;
    activeTimer = setTimeout(async () => {
      await runSweep();
      scheduleNext();
    }, POLL_INTERVAL_MS);
  };
  scheduleNext();
}

main().catch(async (err) => {
  await captureServerError(err, { source: "worker.fatal", extra: { workerId: WORKER_ID } });
  await closePrismaConnections();
  process.exit(1);
});
