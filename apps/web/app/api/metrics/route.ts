import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthUserFromRequest } from "@/lib/auth";
import { pingRedis } from "@/lib/redis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isMetricsAuthorized(req: NextRequest): boolean {
  const configuredToken = (process.env.METRICS_SCRAPE_TOKEN ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  if (configuredToken && auth === `Bearer ${configuredToken}`) {
    return true;
  }
  if (!configuredToken && process.env.NODE_ENV !== "production") {
    return true;
  }
  return false;
}

export async function GET(req: NextRequest) {
  let authorized = isMetricsAuthorized(req);
  if (!authorized) {
    const user = await getAuthUserFromRequest(req);
    if (user && (user.role === "ADMIN" || user.role === "SYSTEM")) {
      authorized = true;
    }
  }

  // Constant-time guard if bearer token was provided but wrong
  const configuredToken = (process.env.METRICS_SCRAPE_TOKEN ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  if (!authorized && configuredToken && auth.startsWith("Bearer ")) {
    const presented = auth.slice(7);
    const a = Buffer.from(presented);
    const b = Buffer.from(configuredToken);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      authorized = true;
    }
  }

  if (!authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  const [
    usersTotal,
    projectsTotal,
    workflowExecTotal,
    aiJobsPending,
    aiJobsFailed,
    bgJobsPending,
    redis,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.project.count(),
    prisma.workflowExecution.count(),
    prisma.aiProcessingJob.count({ where: { status: "PENDING" } }),
    prisma.aiProcessingJob.count({ where: { status: "FAILED" } }),
    prisma.backgroundJob.count({ where: { status: "PENDING" } }),
    pingRedis(),
  ]);

  const mem = process.memoryUsage();
  const redisUp = redis.status === "ready" ? 1 : 0;
  const dbLatencyMs = Date.now() - started;

  const lines = [
    "# HELP nexus_up Web application liveness (1 = up)",
    "# TYPE nexus_up gauge",
    "nexus_up 1",
    "# HELP nexus_redis_up Redis readiness (1 = ready, 0 = degraded/unconfigured)",
    "# TYPE nexus_redis_up gauge",
    `nexus_redis_up ${redisUp}`,
    "# HELP nexus_users_total Registered users count",
    "# TYPE nexus_users_total gauge",
    `nexus_users_total ${usersTotal}`,
    "# HELP nexus_projects_total Active projects count",
    "# TYPE nexus_projects_total gauge",
    `nexus_projects_total ${projectsTotal}`,
    "# HELP nexus_workflow_executions_total Total workflow executions",
    "# TYPE nexus_workflow_executions_total counter",
    `nexus_workflow_executions_total ${workflowExecTotal}`,
    "# HELP nexus_ai_jobs_pending Pending document AI processing jobs",
    "# TYPE nexus_ai_jobs_pending gauge",
    `nexus_ai_jobs_pending ${aiJobsPending}`,
    "# HELP nexus_ai_jobs_failed Failed document AI processing jobs",
    "# TYPE nexus_ai_jobs_failed gauge",
    `nexus_ai_jobs_failed ${aiJobsFailed}`,
    "# HELP nexus_background_jobs_pending Pending platform background jobs",
    "# TYPE nexus_background_jobs_pending gauge",
    `nexus_background_jobs_pending ${bgJobsPending}`,
    "# HELP nexus_process_rss_bytes Node.js resident set size bytes",
    "# TYPE nexus_process_rss_bytes gauge",
    `nexus_process_rss_bytes ${mem.rss}`,
    "# HELP nexus_metrics_scrape_duration_ms Metrics query duration in milliseconds",
    "# TYPE nexus_metrics_scrape_duration_ms gauge",
    `nexus_metrics_scrape_duration_ms ${dbLatencyMs}`,
  ];

  return new NextResponse(`${lines.join("\n")}\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
