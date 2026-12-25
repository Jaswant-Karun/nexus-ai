"use client";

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

export interface PricingAssumption {
  modelId: string;
  name: string;
  provider: string;
  apiModel: string;
  tier: string;
  costPer1kInUsd: number;
  costPer1kOutUsd: number;
  billingNote: string;
}

export interface PlatformAnalyticsPayload {
  range: {
    preset: "24h" | "7d" | "30d" | "90d" | "all" | "custom";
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
    byProvider: Array<{
      provider: string;
      requests: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costUsd: number;
      successCount: number;
      failureCount: number;
      errorRatePct: number | null;
      avgLatencyMs: number | null;
    }>;
    byModel: Array<{
      provider: string;
      model: string;
      requests: number;
      successCount: number;
      failureCount: number;
      errorRatePct: number | null;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costUsd: number;
      avgLatencyMs: number | null;
      p95LatencyMs: number | null;
    }>;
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
    byAgent: Array<{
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
    }>;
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

export const ANALYTICS_SUBNAV = [
  { label: "Cluster Overview", href: "/analytics" },
  { label: "AI & Models", href: "/analytics/ai" },
  { label: "Workflows", href: "/analytics/workflows" },
  { label: "Projects", href: "/analytics/projects" },
  { label: "User Activity", href: "/analytics/users" },
  { label: "Storage & Jobs", href: "/analytics/storage" },
  { label: "RAG & Search", href: "/analytics/search" },
  { label: "Export Telemetry", href: "/analytics/export" },
];

export function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function formatUsd(n: number): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function formatLatency(ms: number | null): string {
  if (ms === null || ms === undefined) return "Unavailable";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export function formatPct(pct: number | null): string {
  if (pct === null || pct === undefined) return "Unavailable";
  return `${pct.toFixed(1)}%`;
}
