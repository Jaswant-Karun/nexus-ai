/**
 * NEXUS AI — Unified Platform Analytics & Dashboard Service
 *
 * Computes all 15 platform KPIs directly from PostgreSQL records:
 *   1. Total users               9. Provider & model usage
 *   2. Active users             10. Token consumption
 *   3. Projects                 11. Estimated cost + pricing assumptions
 *   4. Conversations            12. Latency (avg / p50 / p95)
 *   5. AI requests              13. Error rates
 *   6. Workflow executions      14. RAG usage
 *   7. Success & failed runs    15. Document-processing jobs
 *
 * Strictly distinguishes unavailable (`null` + status "unavailable") from `0`.
 */

import { prisma } from "@/lib/prisma";
import {
  flushUsageWrites,
  getPricingAssumptions,
  queryUsageAnalytics,
  type PersistedUsageModelRow,
  type PersistedUsageProviderSummary,
  type PricingAssumption,
} from "@/lib/ai/usage";

export type AnalyticsRangePreset = "24h" | "7d" | "30d" | "90d" | "all";
export type MetricAvailability = "available" | "zero" | "unavailable";

export interface MetricComparison {
  current: number;
  previous: number | null;
  deltaPct: number | null;
  availability: MetricAvailability;
  note?: string;
}

export interface NullableRateMetric {
  value: number | null;
  previous: number | null;
  deltaPct: number | null;
  availability: MetricAvailability;
  sampleCount: number;
  note?: string;
}

export interface TimeSeriesPoint {
  bucket: string;
  label: string;
  aiRequests: number;
  aiErrors: number;
  tokens: number;
  costUsd: number;
  workflowSuccess: number;
  workflowFailed: number;
  agentRuns: number;
  ragQueries: number;
  docJobs: number;
}

export interface AgentStatRow {
  agentType: string;
  agentName: string;
  runs: number;
  successRuns: number;
  failedRuns: number;
  successRatePct: number | null;
  avgDurationMs: number | null;
  totalTokens: number;
  costUsd: number;
  lastRunAt: string | null;
}

export interface PlatformAnalyticsReport {
  range: {
    preset: AnalyticsRangePreset | "custom";
    from: string | null;
    to: string;
    previousFrom: string | null;
    previousTo: string | null;
    granularity: "hour" | "day";
  };
  scope: "organization" | "cluster";
  organizationId: string;
  users: {
    totalUsers: MetricComparison;
    activeUsers: MetricComparison;
    newUsersInRange: MetricComparison;
    verifiedUsers: number;
    byRole: Array<{ role: string; count: number }>;
  };
  projects: {
    totalProjects: MetricComparison;
    projectsInRange: MetricComparison;
    activeProjects: number;
    completedProjects: number;
    totalTasks: number;
    completedTasks: number;
    totalReports: number;
    byStatus: Array<{ status: string; count: number }>;
  };
  conversations: {
    totalConversations: MetricComparison;
    conversationsInRange: MetricComparison;
    totalMessages: MetricComparison;
    messagesInRange: MetricComparison;
  };
  ai: {
    requests: MetricComparison;
    successCount: number;
    failureCount: number;
    errorRatePct: NullableRateMetric;
    promptTokens: number;
    completionTokens: number;
    totalTokens: MetricComparison;
    avgTokensPerRequest: NullableRateMetric;
    estimatedCostUsd: MetricComparison;
    avgCostPerRequestUsd: NullableRateMetric;
    avgLatencyMs: NullableRateMetric;
    p50LatencyMs: number | null;
    p95LatencyMs: number | null;
    byProvider: PersistedUsageProviderSummary[];
    byModel: PersistedUsageModelRow[];
    bySource: Array<{
      source: string;
      requests: number;
      successCount: number;
      failureCount: number;
      totalTokens: number;
      costUsd: number;
      avgLatencyMs: number | null;
    }>;
    recentRequests: Array<{
      id: string;
      timestamp: string;
      provider: string;
      model: string;
      source: string;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costUsd: number;
      latencyMs: number;
      success: boolean;
      errorMessage?: string;
    }>;
  };
  workflows: {
    totalWorkflows: number;
    activeWorkflows: number;
    activeSchedules: number;
    executions: MetricComparison;
    allTimeExecutions: number;
    completed: number;
    failed: number;
    cancelled: number;
    pausedApproval: number;
    running: number;
    successRatePct: NullableRateMetric;
    failureRatePct: NullableRateMetric;
    avgDurationMs: NullableRateMetric;
    totalTokens: number;
    costUsd: number;
    nodeLatencyByKind: Array<{
      nodeKind: string;
      count: number;
      avgDurationMs: number | null;
      totalTokens: number;
      costUsd: number;
    }>;
    recentExecutions: Array<{
      id: string;
      workflowId: string;
      workflowName: string;
      status: string;
      triggerType: string;
      durationMs: number;
      tokensUsed: number;
      costUsd: number;
      startedAt: string;
    }>;
  };
  agents: {
    deployedAgents: number;
    activeAgents: number;
    executions: MetricComparison;
    successCount: number;
    failedCount: number;
    successRatePct: NullableRateMetric;
    errorRatePct: NullableRateMetric;
    avgDurationMs: NullableRateMetric;
    totalTokens: number;
    costUsd: number;
    byAgent: AgentStatRow[];
    recentAgents: Array<{
      id: string;
      name: string;
      status: string;
      model: string;
      conversations: number;
      createdAt: string;
    }>;
  };
  rag: {
    queries: MetricComparison;
    searchQueries: number;
    qaRequests: number;
    chatRetrievals: number;
    zeroHitCount: number;
    zeroHitRatePct: NullableRateMetric;
    groundedQaRatePct: NullableRateMetric;
    errorRatePct: NullableRateMetric;
    avgLatencyMs: NullableRateMetric;
    avgHitsPerQuery: number | null;
    knowledgeDocs: number;
    indexedDocs: number;
    failedDocs: number;
    totalChunks: number;
    webSearchQueries: number;
  };
  documentJobs: {
    totalJobs: MetricComparison;
    completed: number;
    failed: number;
    pending: number;
    processing: number;
    failureRatePct: NullableRateMetric;
    avgDurationMs: NullableRateMetric;
    byType: Array<{
      jobType: string;
      total: number;
      completed: number;
      failed: number;
      pending: number;
      processing: number;
    }>;
    storageFiles: number;
    storageSizeGB: number;
  };
  pricingAssumptions: {
    methodology: string;
    models: PricingAssumption[];
  };
  availability: {
    database: "available";
    aiTelemetry: MetricAvailability;
    agentTelemetry: MetricAvailability;
    workflowTelemetry: MetricAvailability;
    ragTelemetry: MetricAvailability;
    upstreamAiService: "available" | "unavailable";
    upstreamNote?: string;
  };
  timeSeries: TimeSeriesPoint[];
  recentActivity: Array<{
    id: string;
    kind: "ai" | "workflow" | "agent" | "rag" | "job";
    title: string;
    subtitle: string;
    status: string;
    timestamp: string;
  }>;
}

export function resolveDateWindow(params: {
  range?: string | null;
  from?: string | null;
  to?: string | null;
}): {
  preset: AnalyticsRangePreset | "custom";
  fromDate: Date | null;
  toDate: Date;
  prevFromDate: Date | null;
  prevToDate: Date | null;
  granularity: "hour" | "day";
} {
  const now = new Date();

  if (params.from || params.to) {
    const parsedFrom = params.from ? new Date(params.from) : new Date(now.getTime() - 30 * 86_400_000);
    const parsedTo = params.to ? new Date(params.to) : now;
    if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime()) && parsedFrom <= parsedTo) {
      const span = Math.max(60_000, parsedTo.getTime() - parsedFrom.getTime());
      const prevTo = new Date(parsedFrom.getTime());
      const prevFrom = new Date(parsedFrom.getTime() - span);
      return {
        preset: "custom",
        fromDate: parsedFrom,
        toDate: parsedTo,
        prevFromDate: prevFrom,
        prevToDate: prevTo,
        granularity: span <= 48 * 3_600_000 ? "hour" : "day",
      };
    }
  }

  const rawPreset = (params.range ?? "30d").toLowerCase();
  const preset: AnalyticsRangePreset =
    rawPreset === "24h" || rawPreset === "7d" || rawPreset === "30d" || rawPreset === "90d" || rawPreset === "all"
      ? rawPreset
      : "30d";

  if (preset === "all") {
    return {
      preset,
      fromDate: null,
      toDate: now,
      prevFromDate: null,
      prevToDate: null,
      granularity: "day",
    };
  }

  const durationMs =
    preset === "24h"
      ? 24 * 3_600_000
      : preset === "7d"
        ? 7 * 86_400_000
        : preset === "90d"
          ? 90 * 86_400_000
          : 30 * 86_400_000;

  const fromDate = new Date(now.getTime() - durationMs);
  const prevToDate = new Date(fromDate.getTime());
  const prevFromDate = new Date(fromDate.getTime() - durationMs);

  return {
    preset,
    fromDate,
    toDate: now,
    prevFromDate,
    prevToDate,
    granularity: preset === "24h" ? "hour" : "day",
  };
}

function buildComparison(current: number, previous: number | null): MetricComparison {
  if (previous === null) {
    return {
      current,
      previous: null,
      deltaPct: null,
      availability: current === 0 ? "zero" : "available",
      note: "All-time window has no prior comparison period",
    };
  }
  if (previous === 0) {
    return {
      current,
      previous: 0,
      deltaPct: null,
      availability: current === 0 ? "zero" : "available",
      note: current > 0 ? "No activity in prior comparison period" : undefined,
    };
  }
  const deltaPct = Number((((current - previous) / previous) * 100).toFixed(1));
  return {
    current,
    previous,
    deltaPct,
    availability: current === 0 ? "zero" : "available",
  };
}

function buildRateMetric(params: {
  value: number | null;
  previous: number | null;
  sampleCount: number;
  emptyNote: string;
}): NullableRateMetric {
  if (params.sampleCount === 0 || params.value === null) {
    return {
      value: null,
      previous: params.previous,
      deltaPct: null,
      availability: "unavailable",
      sampleCount: 0,
      note: params.emptyNote,
    };
  }
  const deltaPct =
    params.previous !== null && params.previous > 0
      ? Number((((params.value - params.previous) / params.previous) * 100).toFixed(1))
      : null;

  return {
    value: params.value,
    previous: params.previous,
    deltaPct,
    availability: params.value === 0 ? "zero" : "available",
    sampleCount: params.sampleCount,
  };
}

function formatBucketKey(d: Date, granularity: "hour" | "day"): { bucket: string; label: string } {
  const iso = d.toISOString();
  if (granularity === "hour") {
    return {
      bucket: iso.slice(0, 13),
      label: `${iso.slice(11, 13)}:00`,
    };
  }
  return {
    bucket: iso.slice(0, 10),
    label: iso.slice(5, 10),
  };
}

async function probeUpstreamAiTelemetry(): Promise<{ available: boolean; note?: string }> {
  const aiUrl = process.env.AI_SERVICE_URL?.trim();
  if (!aiUrl) {
    return { available: false, note: "AI_SERVICE_URL is not configured; using PostgreSQL telemetry." };
  }
  try {
    const res = await fetch(`${aiUrl.replace(/\/$/, "")}/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    if (res.ok) return { available: true };
    return { available: false, note: `AI service returned HTTP ${res.status}` };
  } catch {
    return { available: false, note: "Python AI service unreachable; reporting persisted PostgreSQL metrics." };
  }
}

const ANALYTICS_CACHE_TTL_MS = 10_000;
const MAX_ANALYTICS_CACHE_ENTRIES = 200;
const analyticsCache = new Map<string, { expiresAt: number; data: PlatformAnalyticsReport }>();
const analyticsInFlight = new Map<string, Promise<PlatformAnalyticsReport>>();

export function invalidateAnalyticsCache(organizationId?: string): void {
  if (!organizationId) {
    analyticsCache.clear();
    return;
  }
  for (const key of analyticsCache.keys()) {
    if (key.startsWith(`${organizationId}::`)) {
      analyticsCache.delete(key);
    }
  }
}

export async function getPlatformAnalytics(params: {
  organizationId: string;
  range?: string | null;
  from?: string | null;
  to?: string | null;
  scope?: "organization" | "cluster";
  bypassCache?: boolean;
}): Promise<PlatformAnalyticsReport> {
  const scope = params.scope === "cluster" ? "cluster" : "organization";
  const cacheKey = `${params.organizationId}::${scope}::${params.range ?? "30d"}::${params.from ?? ""}::${params.to ?? ""}`;

  if (!params.bypassCache && process.env.DISABLE_ANALYTICS_CACHE !== "1") {
    const cached = analyticsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
    const existingInFlight = analyticsInFlight.get(cacheKey);
    if (existingInFlight) {
      return existingInFlight;
    }
  }

  const computePromise = computePlatformAnalytics(params).then((report) => {
    if (analyticsCache.size >= MAX_ANALYTICS_CACHE_ENTRIES) {
      const oldestKey = analyticsCache.keys().next().value;
      if (oldestKey) analyticsCache.delete(oldestKey);
    }
    analyticsCache.set(cacheKey, { expiresAt: Date.now() + ANALYTICS_CACHE_TTL_MS, data: report });
    return report;
  });

  analyticsInFlight.set(cacheKey, computePromise);
  try {
    return await computePromise;
  } finally {
    analyticsInFlight.delete(cacheKey);
  }
}

async function computePlatformAnalytics(params: {
  organizationId: string;
  range?: string | null;
  from?: string | null;
  to?: string | null;
  scope?: "organization" | "cluster";
}): Promise<PlatformAnalyticsReport> {
  await flushUsageWrites();

  const window = resolveDateWindow({
    range: params.range,
    from: params.from,
    to: params.to,
  });

  const scope = params.scope === "cluster" ? "cluster" : "organization";
  const orgFilter = scope === "cluster" ? {} : { organizationId: params.organizationId };
  const convOrgFilter = scope === "cluster" ? {} : { user: { organizationId: params.organizationId } };
  const msgOrgFilter = scope === "cluster" ? {} : { conversation: { user: { organizationId: params.organizationId } } };
  const jobOrgFilter = scope === "cluster" ? {} : { file: { organizationId: params.organizationId } };

  const currentRangeWhere = window.fromDate
    ? { createdAt: { gte: window.fromDate, lte: window.toDate } }
    : {};
  const prevRangeWhere =
    window.prevFromDate && window.prevToDate
      ? { createdAt: { gte: window.prevFromDate, lt: window.prevToDate } }
      : null;

  const wfCurrentWhere = window.fromDate
    ? { startedAt: { gte: window.fromDate, lte: window.toDate } }
    : {};
  const wfPrevWhere =
    window.prevFromDate && window.prevToDate
      ? { startedAt: { gte: window.prevFromDate, lt: window.prevToDate } }
      : null;

  const [
    totalUsers,
    verifiedUsers,
    roleCounts,
    newUsersCurrent,
    newUsersPrev,
    activeSessionsCurrent,
    activeSessionsPrev,
    loggedInUsersCurrent,
    loggedInUsersPrev,
    totalProjects,
    projectsInRange,
    projectsPrevRange,
    projectStatuses,
    totalTasks,
    completedTasks,
    totalReports,
    totalConversations,
    conversationsInRange,
    conversationsPrevRange,
    totalMessages,
    messagesInRange,
    messagesPrevRange,
    aiCurrent,
    aiPrevious,
    totalWorkflows,
    activeWorkflows,
    activeSchedules,
    allTimeExecutions,
    wfExecCurrent,
    wfExecPrev,
    wfNodeStats,
    recentWorkflowRows,
    deployedAgents,
    activeAgents,
    recentAgents,
    agentExecCurrent,
    agentExecPrev,
    ragLogsCurrent,
    ragLogsPrevCount,
    knowledgeDocs,
    indexedDocs,
    failedDocs,
    totalChunks,
    webSearchQueries,
    docJobsCurrent,
    docJobsPrevCount,
    storageFiles,
    storageSizeAgg,
    upstreamProbe,
  ] = await Promise.all([
    prisma.user.count({ where: orgFilter }),
    prisma.user.count({ where: { ...orgFilter, emailVerifiedAt: { not: null } } }),
    prisma.user.groupBy({ by: ["role"], where: orgFilter, _count: { _all: true } }),
    prisma.user.count({ where: { ...orgFilter, ...currentRangeWhere } }),
    prevRangeWhere ? prisma.user.count({ where: { ...orgFilter, ...prevRangeWhere } }) : Promise.resolve(null),
    prisma.userSession.findMany({
      where: {
        user: orgFilter,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        ...(window.fromDate ? { lastRefreshedAt: { gte: window.fromDate, lte: window.toDate } } : {}),
      },
      select: { userId: true },
      distinct: ["userId"],
    }),
    window.prevFromDate && window.prevToDate
      ? prisma.userSession.findMany({
          where: {
            user: orgFilter,
            lastRefreshedAt: { gte: window.prevFromDate, lt: window.prevToDate },
          },
          select: { userId: true },
          distinct: ["userId"],
        })
      : Promise.resolve(null),
    prisma.user.findMany({
      where: {
        ...orgFilter,
        lastLoginAt: window.fromDate ? { gte: window.fromDate, lte: window.toDate } : { not: null },
      },
      select: { id: true },
    }),
    window.prevFromDate && window.prevToDate
      ? prisma.user.findMany({
          where: {
            ...orgFilter,
            lastLoginAt: { gte: window.prevFromDate, lt: window.prevToDate },
          },
          select: { id: true },
        })
      : Promise.resolve(null),
    prisma.project.count({ where: orgFilter }),
    prisma.project.count({ where: { ...orgFilter, ...currentRangeWhere } }),
    prevRangeWhere ? prisma.project.count({ where: { ...orgFilter, ...prevRangeWhere } }) : Promise.resolve(null),
    prisma.project.groupBy({ by: ["status"], where: orgFilter, _count: { _all: true } }),
    prisma.projectTask.count({ where: orgFilter }),
    prisma.projectTask.count({ where: { ...orgFilter, status: "DONE" } }),
    prisma.report.count({ where: orgFilter }),
    prisma.conversation.count({ where: convOrgFilter }),
    prisma.conversation.count({ where: { ...convOrgFilter, ...currentRangeWhere } }),
    prevRangeWhere
      ? prisma.conversation.count({ where: { ...convOrgFilter, ...prevRangeWhere } })
      : Promise.resolve(null),
    prisma.message.count({ where: msgOrgFilter }),
    prisma.message.count({ where: { ...msgOrgFilter, ...currentRangeWhere } }),
    prevRangeWhere
      ? prisma.message.count({ where: { ...msgOrgFilter, ...prevRangeWhere } })
      : Promise.resolve(null),
    queryUsageAnalytics({
      organizationId: scope === "cluster" ? undefined : params.organizationId,
      from: window.fromDate ?? undefined,
      to: window.toDate,
      limit: 50,
    }),
    window.prevFromDate && window.prevToDate
      ? queryUsageAnalytics({
          organizationId: scope === "cluster" ? undefined : params.organizationId,
          from: window.prevFromDate,
          to: window.prevToDate,
          limit: 1,
        })
      : Promise.resolve(null),
    prisma.workflow.count({ where: orgFilter }),
    prisma.workflow.count({ where: { ...orgFilter, status: "ACTIVE" } }),
    prisma.workflowSchedule.count({ where: { ...orgFilter, enabled: true } }),
    prisma.workflowExecution.count({ where: orgFilter }),
    prisma.workflowExecution.findMany({
      where: { ...orgFilter, ...wfCurrentWhere },
      orderBy: { startedAt: "desc" },
      take: 1_500,
      select: {
        id: true,
        workflowId: true,
        status: true,
        triggerType: true,
        durationMs: true,
        tokensUsed: true,
        costUsd: true,
        startedAt: true,
        workflow: { select: { name: true } },
      },
    }),
    wfPrevWhere
      ? prisma.workflowExecution.findMany({
          where: { ...orgFilter, ...wfPrevWhere },
          select: { status: true, durationMs: true },
          take: 1_500,
        })
      : Promise.resolve(null),
    prisma.workflowNodeExecution.groupBy({
      by: ["nodeKind"],
      where: {
        execution: { ...orgFilter, ...wfCurrentWhere },
      },
      _count: { _all: true },
      _avg: { durationMs: true },
      _sum: { tokensUsed: true, costUsd: true },
    }),
    prisma.workflowExecution.findMany({
      where: { ...orgFilter, ...wfCurrentWhere },
      orderBy: { startedAt: "desc" },
      take: 12,
      select: {
        id: true,
        workflowId: true,
        status: true,
        triggerType: true,
        durationMs: true,
        tokensUsed: true,
        costUsd: true,
        startedAt: true,
        workflow: { select: { name: true } },
      },
    }),
    prisma.agent.count({ where: orgFilter }),
    prisma.agent.count({ where: { ...orgFilter, status: "ACTIVE" } }),
    prisma.agent.findMany({
      where: orgFilter,
      orderBy: { createdAt: "desc" },
      take: 6,
      include: { _count: { select: { conversations: true } } },
    }),
    prisma.agentExecution.findMany({
      where: { ...orgFilter, ...currentRangeWhere },
      orderBy: { createdAt: "desc" },
      take: 1_500,
    }),
    prevRangeWhere
      ? prisma.agentExecution.findMany({
          where: { ...orgFilter, ...prevRangeWhere },
          select: { success: true, durationMs: true },
          take: 1_500,
        })
      : Promise.resolve(null),
    prisma.ragQueryLog.findMany({
      where: { ...orgFilter, ...currentRangeWhere },
      orderBy: { createdAt: "desc" },
      take: 1_500,
    }),
    prevRangeWhere
      ? prisma.ragQueryLog.count({ where: { ...orgFilter, ...prevRangeWhere } })
      : Promise.resolve(null),
    prisma.knowledgeDocument.count({ where: orgFilter }),
    prisma.knowledgeDocument.count({ where: { ...orgFilter, status: "INDEXED" } }),
    prisma.knowledgeDocument.count({ where: { ...orgFilter, status: "FAILED" } }),
    prisma.knowledgeChunk.count({ where: orgFilter }),
    prisma.searchLog.count({ where: { ...orgFilter, ...currentRangeWhere } }),
    prisma.aiProcessingJob.findMany({
      where: { ...jobOrgFilter, ...currentRangeWhere },
      orderBy: { createdAt: "desc" },
      take: 1_500,
      select: {
        id: true,
        jobType: true,
        status: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
      },
    }),
    prevRangeWhere
      ? prisma.aiProcessingJob.count({ where: { ...jobOrgFilter, ...prevRangeWhere } })
      : Promise.resolve(null),
    prisma.storageFile.count({ where: { ...orgFilter, isTrashed: false } }),
    prisma.storageFile.aggregate({
      where: { ...orgFilter, isTrashed: false },
      _sum: { sizeBytes: true },
    }),
    probeUpstreamAiTelemetry(),
  ]);

  // Distinct active users in current & previous periods (sessions, logins, AI usage, workflows, agents, RAG)
  const activeUserIdsCurrent = new Set<string>([
    ...activeSessionsCurrent.map((s) => s.userId),
    ...loggedInUsersCurrent.map((u) => u.id),
    ...aiCurrent.recent.map((r) => r.userId).filter((v): v is string => Boolean(v)),
    ...agentExecCurrent.map((a) => a.userId).filter((v): v is string => Boolean(v)),
    ...ragLogsCurrent.map((r) => r.userId).filter((v): v is string => Boolean(v)),
  ]);
  const activeUserIdsPrev =
    activeSessionsPrev && loggedInUsersPrev
      ? new Set<string>([
          ...activeSessionsPrev.map((s) => s.userId),
          ...loggedInUsersPrev.map((u) => u.id),
        ])
      : null;

  // Workflows aggregation
  const wfCompleted = wfExecCurrent.filter((e) => e.status === "COMPLETED").length;
  const wfFailed = wfExecCurrent.filter((e) => e.status === "FAILED").length;
  const wfCancelled = wfExecCurrent.filter((e) => e.status === "CANCELLED").length;
  const wfPaused = wfExecCurrent.filter((e) => e.status === "PAUSED_APPROVAL").length;
  const wfRunning = wfExecCurrent.filter((e) => e.status === "RUNNING" || e.status === "PENDING").length;
  const wfTerminal = wfCompleted + wfFailed;
  const wfSuccessRate = wfTerminal > 0 ? Number(((wfCompleted / wfTerminal) * 100).toFixed(1)) : null;
  const wfFailureRate = wfTerminal > 0 ? Number(((wfFailed / wfTerminal) * 100).toFixed(1)) : null;
  const wfDurations = wfExecCurrent.map((e) => e.durationMs).filter((d) => d > 0);
  const wfAvgDuration =
    wfDurations.length > 0 ? Math.round(wfDurations.reduce((a, b) => a + b, 0) / wfDurations.length) : null;

  const wfPrevTerminal = wfExecPrev
    ? wfExecPrev.filter((e) => e.status === "COMPLETED" || e.status === "FAILED")
    : null;
  const wfPrevSuccessRate =
    wfPrevTerminal && wfPrevTerminal.length > 0
      ? Number(
          (
            (wfPrevTerminal.filter((e) => e.status === "COMPLETED").length / wfPrevTerminal.length) *
            100
          ).toFixed(1),
        )
      : null;
  const wfPrevFailureRate =
    wfPrevTerminal && wfPrevTerminal.length > 0
      ? Number(
          (
            (wfPrevTerminal.filter((e) => e.status === "FAILED").length / wfPrevTerminal.length) *
            100
          ).toFixed(1),
        )
      : null;
  const wfPrevDurations = wfExecPrev ? wfExecPrev.map((e) => e.durationMs).filter((d) => d > 0) : [];
  const wfPrevAvgDuration =
    wfPrevDurations.length > 0
      ? Math.round(wfPrevDurations.reduce((a, b) => a + b, 0) / wfPrevDurations.length)
      : null;

  // Agent execution statistics
  const agentMap = new Map<
    string,
    {
      agentType: string;
      agentName: string;
      runs: number;
      successRuns: number;
      failedRuns: number;
      durations: number[];
      totalTokens: number;
      costUsd: number;
      lastRunAt: string | null;
    }
  >();

  let agentSuccessCount = 0;
  let agentFailedCount = 0;
  let agentTotalTokens = 0;
  let agentTotalCost = 0;
  const agentDurations: number[] = [];

  for (const row of agentExecCurrent) {
    if (row.success) agentSuccessCount++;
    else agentFailedCount++;
    agentTotalTokens += row.tokensUsed;
    agentTotalCost += row.costUsd;
    if (row.durationMs > 0) agentDurations.push(row.durationMs);

    const existing = agentMap.get(row.agentType) ?? {
      agentType: row.agentType,
      agentName: row.agentName,
      runs: 0,
      successRuns: 0,
      failedRuns: 0,
      durations: [],
      totalTokens: 0,
      costUsd: 0,
      lastRunAt: null,
    };
    existing.runs++;
    if (row.success) existing.successRuns++;
    else existing.failedRuns++;
    if (row.durationMs > 0) existing.durations.push(row.durationMs);
    existing.totalTokens += row.tokensUsed;
    existing.costUsd += row.costUsd;
    const iso = row.createdAt.toISOString();
    if (!existing.lastRunAt || iso > existing.lastRunAt) existing.lastRunAt = iso;
    agentMap.set(row.agentType, existing);
  }

  const byAgent: AgentStatRow[] = Array.from(agentMap.values())
    .map((a) => ({
      agentType: a.agentType,
      agentName: a.agentName,
      runs: a.runs,
      successRuns: a.successRuns,
      failedRuns: a.failedRuns,
      successRatePct: a.runs > 0 ? Number(((a.successRuns / a.runs) * 100).toFixed(1)) : null,
      avgDurationMs:
        a.durations.length > 0
          ? Math.round(a.durations.reduce((acc, v) => acc + v, 0) / a.durations.length)
          : null,
      totalTokens: a.totalTokens,
      costUsd: Number(a.costUsd.toFixed(6)),
      lastRunAt: a.lastRunAt,
    }))
    .sort((a, b) => b.runs - a.runs);

  const agentAvgDuration =
    agentDurations.length > 0
      ? Math.round(agentDurations.reduce((acc, v) => acc + v, 0) / agentDurations.length)
      : null;
  const agentPrevFailRate =
    agentExecPrev && agentExecPrev.length > 0
      ? Number(
          ((agentExecPrev.filter((a) => !a.success).length / agentExecPrev.length) * 100).toFixed(1),
        )
      : null;
  const agentPrevSuccRate =
    agentExecPrev && agentExecPrev.length > 0
      ? Number(
          ((agentExecPrev.filter((a) => a.success).length / agentExecPrev.length) * 100).toFixed(1),
        )
      : null;
  const agentPrevDurations = agentExecPrev
    ? agentExecPrev.map((a) => a.durationMs).filter((d) => d > 0)
    : [];
  const agentPrevAvgDuration =
    agentPrevDurations.length > 0
      ? Math.round(agentPrevDurations.reduce((acc, v) => acc + v, 0) / agentPrevDurations.length)
      : null;

  // RAG statistics
  const ragTotal = ragLogsCurrent.length;
  const ragSearchCount = ragLogsCurrent.filter((r) => r.operation === "search").length;
  const ragQaRows = ragLogsCurrent.filter((r) => r.operation === "qa");
  const ragChatCount = ragLogsCurrent.filter((r) => r.operation === "chat_retrieval").length;
  const ragZeroHits = ragLogsCurrent.filter((r) => r.hitCount === 0).length;
  const ragErrors = ragLogsCurrent.filter((r) => r.status === "error").length;
  const ragLatencies = ragLogsCurrent.map((r) => r.latencyMs).filter((l) => l > 0);
  const ragAvgLatency =
    ragLatencies.length > 0
      ? Math.round(ragLatencies.reduce((acc, v) => acc + v, 0) / ragLatencies.length)
      : null;
  const ragAvgHits =
    ragTotal > 0
      ? Number((ragLogsCurrent.reduce((acc, r) => acc + r.hitCount, 0) / ragTotal).toFixed(2))
      : null;
  const ragGroundedCount = ragQaRows.filter((r) => r.grounded === true).length;

  // Document-processing jobs breakdown
  const jobsCompleted = docJobsCurrent.filter((j) => j.status === "COMPLETED").length;
  const jobsFailed = docJobsCurrent.filter((j) => j.status === "FAILED").length;
  const jobsPending = docJobsCurrent.filter((j) => j.status === "PENDING").length;
  const jobsProcessing = docJobsCurrent.filter((j) => j.status === "PROCESSING").length;
  const jobsTerminal = jobsCompleted + jobsFailed;
  const jobDurations = docJobsCurrent
    .filter((j) => j.startedAt && j.completedAt)
    .map((j) => Math.max(0, j.completedAt!.getTime() - j.startedAt!.getTime()));
  const jobAvgDuration =
    jobDurations.length > 0
      ? Math.round(jobDurations.reduce((a, b) => a + b, 0) / jobDurations.length)
      : null;

  const jobTypeMap = new Map<
    string,
    { jobType: string; total: number; completed: number; failed: number; pending: number; processing: number }
  >();
  for (const j of docJobsCurrent) {
    const entry = jobTypeMap.get(j.jobType) ?? {
      jobType: j.jobType,
      total: 0,
      completed: 0,
      failed: 0,
      pending: 0,
      processing: 0,
    };
    entry.total++;
    if (j.status === "COMPLETED") entry.completed++;
    else if (j.status === "FAILED") entry.failed++;
    else if (j.status === "PROCESSING") entry.processing++;
    else entry.pending++;
    jobTypeMap.set(j.jobType, entry);
  }

  // Time-series buckets across the window
  const seriesMap = new Map<string, TimeSeriesPoint>();
  const seriesFrom = window.fromDate ?? new Date(window.toDate.getTime() - 29 * 86_400_000);
  const stepMs = window.granularity === "hour" ? 3_600_000 : 86_400_000;
  for (let ts = seriesFrom.getTime(); ts <= window.toDate.getTime(); ts += stepMs) {
    const { bucket, label } = formatBucketKey(new Date(ts), window.granularity);
    if (!seriesMap.has(bucket)) {
      seriesMap.set(bucket, {
        bucket,
        label,
        aiRequests: 0,
        aiErrors: 0,
        tokens: 0,
        costUsd: 0,
        workflowSuccess: 0,
        workflowFailed: 0,
        agentRuns: 0,
        ragQueries: 0,
        docJobs: 0,
      });
    }
  }

  const ensureBucket = (d: Date) => {
    const { bucket, label } = formatBucketKey(d, window.granularity);
    let point = seriesMap.get(bucket);
    if (!point) {
      point = {
        bucket,
        label,
        aiRequests: 0,
        aiErrors: 0,
        tokens: 0,
        costUsd: 0,
        workflowSuccess: 0,
        workflowFailed: 0,
        agentRuns: 0,
        ragQueries: 0,
        docJobs: 0,
      };
      seriesMap.set(bucket, point);
    }
    return point;
  };

  for (const r of aiCurrent.recent) {
    const pt = ensureBucket(new Date(r.timestamp));
    pt.aiRequests++;
    if (!r.success) pt.aiErrors++;
    pt.tokens += r.totalTokens;
    pt.costUsd = Number((pt.costUsd + r.costUsd).toFixed(6));
  }
  for (const w of wfExecCurrent) {
    const pt = ensureBucket(w.startedAt);
    if (w.status === "COMPLETED") pt.workflowSuccess++;
    else if (w.status === "FAILED") pt.workflowFailed++;
  }
  for (const a of agentExecCurrent) {
    ensureBucket(a.createdAt).agentRuns++;
  }
  for (const q of ragLogsCurrent) {
    ensureBucket(q.createdAt).ragQueries++;
  }
  for (const j of docJobsCurrent) {
    ensureBucket(j.createdAt).docJobs++;
  }

  const timeSeries = Array.from(seriesMap.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));

  // Recent unified activity feed (real events only)
  const recentActivity = [
    ...recentWorkflowRows.slice(0, 4).map((w) => ({
      id: `wf_${w.id}`,
      kind: "workflow" as const,
      title: `Workflow: ${w.workflow.name}`,
      subtitle: `${w.triggerType} trigger · ${w.durationMs}ms · ${w.tokensUsed} tokens`,
      status: w.status,
      timestamp: w.startedAt.toISOString(),
    })),
    ...agentExecCurrent.slice(0, 4).map((a) => ({
      id: `ag_${a.id}`,
      kind: "agent" as const,
      title: `Agent: ${a.agentName}`,
      subtitle: `${a.modelUsed || "auto"} · ${Math.round(a.durationMs)}ms`,
      status: a.success ? "COMPLETED" : "FAILED",
      timestamp: a.createdAt.toISOString(),
    })),
    ...aiCurrent.recent.slice(0, 4).map((ev) => ({
      id: `ai_${ev.id}`,
      kind: "ai" as const,
      title: `${ev.provider}/${ev.model}`,
      subtitle: `${ev.source ?? "chat"} · ${ev.totalTokens} tokens · ${ev.latencyMs}ms`,
      status: ev.success ? "COMPLETED" : "FAILED",
      timestamp: ev.timestamp,
    })),
    ...ragLogsCurrent.slice(0, 3).map((r) => ({
      id: `rag_${r.id}`,
      kind: "rag" as const,
      title: `RAG ${r.operation}: ${r.query.slice(0, 48)}`,
      subtitle: `${r.mode} · ${r.hitCount} hit(s) · ${r.latencyMs}ms`,
      status: r.status.toUpperCase(),
      timestamp: r.createdAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, 10);

  const storageSizeGB = Number((Number(storageSizeAgg._sum.sizeBytes ?? 0) / 1e9).toFixed(3));
  const aiAvgCostPerRequest =
    aiCurrent.totals.requests > 0
      ? Number((aiCurrent.totals.costUsd / aiCurrent.totals.requests).toFixed(6))
      : null;
  const aiPrevAvgCostPerRequest =
    aiPrevious && aiPrevious.totals.requests > 0
      ? Number((aiPrevious.totals.costUsd / aiPrevious.totals.requests).toFixed(6))
      : null;

  return {
    range: {
      preset: window.preset,
      from: window.fromDate ? window.fromDate.toISOString() : null,
      to: window.toDate.toISOString(),
      previousFrom: window.prevFromDate ? window.prevFromDate.toISOString() : null,
      previousTo: window.prevToDate ? window.prevToDate.toISOString() : null,
      granularity: window.granularity,
    },
    scope,
    organizationId: params.organizationId,
    users: {
      totalUsers: buildComparison(totalUsers, totalUsers),
      activeUsers: buildComparison(
        activeUserIdsCurrent.size,
        activeUserIdsPrev ? activeUserIdsPrev.size : null,
      ),
      newUsersInRange: buildComparison(newUsersCurrent, newUsersPrev),
      verifiedUsers,
      byRole: roleCounts.map((r) => ({ role: r.role, count: r._count._all })),
    },
    projects: {
      totalProjects: buildComparison(totalProjects, totalProjects),
      projectsInRange: buildComparison(projectsInRange, projectsPrevRange),
      activeProjects: projectStatuses
        .filter((s) => s.status.toLowerCase() === "active" || s.status.toLowerCase() === "in_progress")
        .reduce((sum, s) => sum + s._count._all, 0),
      completedProjects: projectStatuses
        .filter((s) => s.status.toLowerCase() === "completed" || s.status.toLowerCase() === "done")
        .reduce((sum, s) => sum + s._count._all, 0),
      totalTasks,
      completedTasks,
      totalReports,
      byStatus: projectStatuses.map((s) => ({ status: s.status, count: s._count._all })),
    },
    conversations: {
      totalConversations: buildComparison(totalConversations, totalConversations),
      conversationsInRange: buildComparison(conversationsInRange, conversationsPrevRange),
      totalMessages: buildComparison(totalMessages, totalMessages),
      messagesInRange: buildComparison(messagesInRange, messagesPrevRange),
    },
    ai: {
      requests: buildComparison(
        aiCurrent.totals.requests,
        aiPrevious ? aiPrevious.totals.requests : null,
      ),
      successCount: aiCurrent.totals.successCount,
      failureCount: aiCurrent.totals.failureCount,
      errorRatePct: buildRateMetric({
        value: aiCurrent.totals.errorRatePct,
        previous: aiPrevious?.totals.errorRatePct ?? null,
        sampleCount: aiCurrent.totals.requests,
        emptyNote: "No AI inference requests recorded in this range",
      }),
      promptTokens: aiCurrent.totals.promptTokens,
      completionTokens: aiCurrent.totals.completionTokens,
      totalTokens: buildComparison(
        aiCurrent.totals.totalTokens,
        aiPrevious ? aiPrevious.totals.totalTokens : null,
      ),
      avgTokensPerRequest: buildRateMetric({
        value: aiCurrent.totals.avgTokensPerRequest,
        previous: aiPrevious?.totals.avgTokensPerRequest ?? null,
        sampleCount: aiCurrent.totals.requests,
        emptyNote: "Unavailable until at least one AI request is recorded",
      }),
      estimatedCostUsd: buildComparison(
        aiCurrent.totals.costUsd,
        aiPrevious ? aiPrevious.totals.costUsd : null,
      ),
      avgCostPerRequestUsd: buildRateMetric({
        value: aiAvgCostPerRequest,
        previous: aiPrevAvgCostPerRequest,
        sampleCount: aiCurrent.totals.requests,
        emptyNote: "Unavailable until at least one AI request is recorded",
      }),
      avgLatencyMs: buildRateMetric({
        value: aiCurrent.totals.avgLatencyMs,
        previous: aiPrevious?.totals.avgLatencyMs ?? null,
        sampleCount: aiCurrent.totals.avgLatencyMs !== null ? aiCurrent.totals.requests : 0,
        emptyNote: "No latency samples recorded in this range",
      }),
      p50LatencyMs: aiCurrent.totals.p50LatencyMs,
      p95LatencyMs: aiCurrent.totals.p95LatencyMs,
      byProvider: aiCurrent.summary,
      byModel: aiCurrent.byModel,
      bySource: aiCurrent.bySource,
      recentRequests: aiCurrent.recent.map((r) => ({
        id: r.id,
        timestamp: r.timestamp,
        provider: r.provider,
        model: r.model,
        source: r.source ?? "chat",
        promptTokens: r.promptTokens,
        completionTokens: r.completionTokens,
        totalTokens: r.totalTokens,
        costUsd: r.costUsd,
        latencyMs: r.latencyMs,
        success: r.success,
        errorMessage: r.errorMessage,
      })),
    },
    workflows: {
      totalWorkflows,
      activeWorkflows,
      activeSchedules,
      executions: buildComparison(
        wfExecCurrent.length,
        wfExecPrev ? wfExecPrev.length : null,
      ),
      allTimeExecutions,
      completed: wfCompleted,
      failed: wfFailed,
      cancelled: wfCancelled,
      pausedApproval: wfPaused,
      running: wfRunning,
      successRatePct: buildRateMetric({
        value: wfSuccessRate,
        previous: wfPrevSuccessRate,
        sampleCount: wfTerminal,
        emptyNote: "No completed or failed workflow executions in this range",
      }),
      failureRatePct: buildRateMetric({
        value: wfFailureRate,
        previous: wfPrevFailureRate,
        sampleCount: wfTerminal,
        emptyNote: "No completed or failed workflow executions in this range",
      }),
      avgDurationMs: buildRateMetric({
        value: wfAvgDuration,
        previous: wfPrevAvgDuration,
        sampleCount: wfDurations.length,
        emptyNote: "No workflow duration samples in this range",
      }),
      totalTokens: wfExecCurrent.reduce((sum, w) => sum + w.tokensUsed, 0),
      costUsd: Number(wfExecCurrent.reduce((sum, w) => sum + w.costUsd, 0).toFixed(6)),
      nodeLatencyByKind: wfNodeStats.map((ns) => ({
        nodeKind: ns.nodeKind,
        count: ns._count._all,
        avgDurationMs: ns._avg.durationMs !== null ? Math.round(ns._avg.durationMs) : null,
        totalTokens: ns._sum.tokensUsed ?? 0,
        costUsd: Number((ns._sum.costUsd ?? 0).toFixed(6)),
      })),
      recentExecutions: recentWorkflowRows.map((w) => ({
        id: w.id,
        workflowId: w.workflowId,
        workflowName: w.workflow.name,
        status: w.status,
        triggerType: w.triggerType,
        durationMs: w.durationMs,
        tokensUsed: w.tokensUsed,
        costUsd: Number(w.costUsd.toFixed(6)),
        startedAt: w.startedAt.toISOString(),
      })),
    },
    agents: {
      deployedAgents,
      activeAgents,
      executions: buildComparison(
        agentExecCurrent.length,
        agentExecPrev ? agentExecPrev.length : null,
      ),
      successCount: agentSuccessCount,
      failedCount: agentFailedCount,
      successRatePct: buildRateMetric({
        value:
          agentExecCurrent.length > 0
            ? Number(((agentSuccessCount / agentExecCurrent.length) * 100).toFixed(1))
            : null,
        previous: agentPrevSuccRate,
        sampleCount: agentExecCurrent.length,
        emptyNote: "No agent executions recorded in this range",
      }),
      errorRatePct: buildRateMetric({
        value:
          agentExecCurrent.length > 0
            ? Number(((agentFailedCount / agentExecCurrent.length) * 100).toFixed(1))
            : null,
        previous: agentPrevFailRate,
        sampleCount: agentExecCurrent.length,
        emptyNote: "No agent executions recorded in this range",
      }),
      avgDurationMs: buildRateMetric({
        value: agentAvgDuration,
        previous: agentPrevAvgDuration,
        sampleCount: agentDurations.length,
        emptyNote: "No agent execution duration samples in this range",
      }),
      totalTokens: agentTotalTokens,
      costUsd: Number(agentTotalCost.toFixed(6)),
      byAgent,
      recentAgents: recentAgents.map((a) => ({
        id: a.id,
        name: a.name,
        status: a.status,
        model: (a.config as { model?: string } | null)?.model ?? "auto",
        conversations: a._count.conversations,
        createdAt: a.createdAt.toISOString(),
      })),
    },
    rag: {
      queries: buildComparison(ragTotal, ragLogsPrevCount),
      searchQueries: ragSearchCount,
      qaRequests: ragQaRows.length,
      chatRetrievals: ragChatCount,
      zeroHitCount: ragZeroHits,
      zeroHitRatePct: buildRateMetric({
        value: ragTotal > 0 ? Number(((ragZeroHits / ragTotal) * 100).toFixed(1)) : null,
        previous: null,
        sampleCount: ragTotal,
        emptyNote: "No RAG retrieval queries recorded in this range",
      }),
      groundedQaRatePct: buildRateMetric({
        value:
          ragQaRows.length > 0
            ? Number(((ragGroundedCount / ragQaRows.length) * 100).toFixed(1))
            : null,
        previous: null,
        sampleCount: ragQaRows.length,
        emptyNote: "No RAG Q&A requests recorded in this range",
      }),
      errorRatePct: buildRateMetric({
        value: ragTotal > 0 ? Number(((ragErrors / ragTotal) * 100).toFixed(1)) : null,
        previous: null,
        sampleCount: ragTotal,
        emptyNote: "No RAG queries recorded in this range",
      }),
      avgLatencyMs: buildRateMetric({
        value: ragAvgLatency,
        previous: null,
        sampleCount: ragLatencies.length,
        emptyNote: "No RAG latency samples recorded in this range",
      }),
      avgHitsPerQuery: ragAvgHits,
      knowledgeDocs,
      indexedDocs,
      failedDocs,
      totalChunks,
      webSearchQueries,
    },
    documentJobs: {
      totalJobs: buildComparison(docJobsCurrent.length, docJobsPrevCount),
      completed: jobsCompleted,
      failed: jobsFailed,
      pending: jobsPending,
      processing: jobsProcessing,
      failureRatePct: buildRateMetric({
        value: jobsTerminal > 0 ? Number(((jobsFailed / jobsTerminal) * 100).toFixed(1)) : null,
        previous: null,
        sampleCount: jobsTerminal,
        emptyNote: "No finished document-processing jobs in this range",
      }),
      avgDurationMs: buildRateMetric({
        value: jobAvgDuration,
        previous: null,
        sampleCount: jobDurations.length,
        emptyNote: "No completed document job timing samples in this range",
      }),
      byType: Array.from(jobTypeMap.values()).sort((a, b) => b.total - a.total),
      storageFiles,
      storageSizeGB,
    },
    pricingAssumptions: {
      methodology:
        "Estimated costs multiply recorded prompt and completion token counts by each model's configured USD per 1,000 token catalog rate (PROVIDER_CONFIGS). Failed attempts are recorded with $0.00 cost; local Ollama / ML-Core fallback runs are billed at $0.00 API cost. Enterprise discounts, cached-input pricing, and vendor rounding may cause actual invoices to differ.",
      models: getPricingAssumptions(),
    },
    availability: {
      database: "available",
      aiTelemetry: aiCurrent.totals.requests > 0 ? "available" : "unavailable",
      agentTelemetry: agentExecCurrent.length > 0 ? "available" : "unavailable",
      workflowTelemetry: wfExecCurrent.length > 0 ? "available" : "unavailable",
      ragTelemetry: ragTotal > 0 ? "available" : "unavailable",
      upstreamAiService: upstreamProbe.available ? "available" : "unavailable",
      upstreamNote: upstreamProbe.note,
    },
    timeSeries,
    recentActivity,
  };
}

export function analyticsReportToCsv(report: PlatformAnalyticsReport): string {
  const lines: string[] = [];
  lines.push("Section,Metric,Current,Previous,DeltaPct,Availability,Notes");

  const pushMetric = (section: string, metric: string, m: MetricComparison, unit = "") => {
    lines.push(
      [
        section,
        metric,
        `${m.current}${unit}`,
        m.previous === null ? "UNAVAILABLE" : `${m.previous}${unit}`,
        m.deltaPct === null ? "N/A" : `${m.deltaPct}%`,
        m.availability,
        `"${(m.note ?? "").replace(/"/g, '""')}"`,
      ].join(","),
    );
  };

  const pushRate = (section: string, metric: string, r: NullableRateMetric, unit = "") => {
    lines.push(
      [
        section,
        metric,
        r.value === null ? "UNAVAILABLE" : `${r.value}${unit}`,
        r.previous === null ? "UNAVAILABLE" : `${r.previous}${unit}`,
        r.deltaPct === null ? "N/A" : `${r.deltaPct}%`,
        r.availability,
        `"${(r.note ?? "").replace(/"/g, '""')}"`,
      ].join(","),
    );
  };

  pushMetric("Users", "Total Users", report.users.totalUsers);
  pushMetric("Users", "Active Users", report.users.activeUsers);
  pushMetric("Projects", "Total Projects", report.projects.totalProjects);
  pushMetric("Conversations", "Total Conversations", report.conversations.totalConversations);
  pushMetric("AI", "AI Requests", report.ai.requests);
  pushMetric("AI", "Total Tokens", report.ai.totalTokens);
  pushMetric("AI", "Estimated Cost USD", report.ai.estimatedCostUsd, " USD");
  pushRate("AI", "Avg Latency ms", report.ai.avgLatencyMs, "ms");
  pushRate("AI", "Error Rate Pct", report.ai.errorRatePct, "%");
  pushMetric("Workflows", "Workflow Executions", report.workflows.executions);
  pushRate("Workflows", "Workflow Success Rate", report.workflows.successRatePct, "%");
  pushRate("Workflows", "Workflow Failure Rate", report.workflows.failureRatePct, "%");
  pushMetric("Agents", "Agent Executions", report.agents.executions);
  pushRate("Agents", "Agent Failure Rate", report.agents.errorRatePct, "%");
  pushMetric("RAG", "RAG Queries", report.rag.queries);
  pushRate("RAG", "RAG Latency ms", report.rag.avgLatencyMs, "ms");
  pushMetric("DocumentJobs", "Document Processing Jobs", report.documentJobs.totalJobs);
  pushRate("DocumentJobs", "Document Job Failure Rate", report.documentJobs.failureRatePct, "%");

  lines.push("");
  lines.push("Bucket,Label,AIRequests,AIErrors,Tokens,CostUSD,WorkflowSuccess,WorkflowFailed,AgentRuns,RagQueries,DocJobs");
  for (const pt of report.timeSeries) {
    lines.push(
      [
        pt.bucket,
        pt.label,
        pt.aiRequests,
        pt.aiErrors,
        pt.tokens,
        pt.costUsd,
        pt.workflowSuccess,
        pt.workflowFailed,
        pt.agentRuns,
        pt.ragQueries,
        pt.docJobs,
      ].join(","),
    );
  }

  return lines.join("\n");
}
