import { authFetch } from "@/lib/auth-fetch";
import type {
  DagEdge,
  DagNode,
  DagValidationResult,
  WorkflowFieldSchema,
} from "@/lib/workflow-schemas";

export interface SavedWorkflow {
  id: string;
  name: string;
  description: string;
  status: "ACTIVE" | "INACTIVE" | "DRAFT";
  version: number;
  nodes: DagNode[];
  edges: DagEdge[];
  inputSchema?: WorkflowFieldSchema | null;
  outputSchema?: WorkflowFieldSchema | null;
  settings?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
  createdBy?: { name: string; email: string };
  _count?: { versions: number; executions: number; schedules: number };
  executions?: WorkflowExecutionSummary[];
  versions?: WorkflowVersionRecord[];
  schedules?: WorkflowScheduleRecord[];
  dagValidation?: DagValidationResult;
}

export interface WorkflowVersionRecord {
  id: string;
  workflowId: string;
  version: number;
  name: string;
  description: string;
  nodes: DagNode[];
  edges: DagEdge[];
  inputSchema?: WorkflowFieldSchema | null;
  outputSchema?: WorkflowFieldSchema | null;
  changelog?: string | null;
  createdAt: string;
  createdBy?: { name: string; email: string };
}

export interface WorkflowExecutionSummary {
  id: string;
  workflowId: string;
  workflowVersion: number;
  triggerType: string;
  status: "PENDING" | "RUNNING" | "PAUSED_APPROVAL" | "COMPLETED" | "FAILED" | "CANCELLED";
  error?: string | null;
  pausedNodeId?: string | null;
  totalNodes: number;
  completedNodes: number;
  failedNodes: number;
  skippedNodes: number;
  tokensUsed: number;
  costUsd: number;
  durationMs: number;
  startedAt: string;
  completedAt?: string | null;
  workflow?: { id: string; name: string; version: number };
  triggeredBy?: { id: string; name: string; email: string };
}

export interface WorkflowNodeExecutionRecord {
  id: string;
  executionId: string;
  nodeId: string;
  nodeKind: string;
  label: string;
  wave: number;
  status: "PENDING" | "RUNNING" | "WAITING_APPROVAL" | "COMPLETED" | "FAILED" | "SKIPPED" | "CANCELLED";
  attempts: number;
  input?: unknown;
  output?: unknown;
  error?: string | null;
  tokensUsed: number;
  costUsd: number;
  durationMs: number;
  approvalNote?: string | null;
  approvedById?: string | null;
  approvedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface WorkflowExecutionLogRecord {
  id: string;
  executionId: string;
  nodeId?: string | null;
  level: string;
  event: string;
  message: string;
  metadata?: unknown;
  createdAt: string;
}

export interface WorkflowExecutionDetail extends WorkflowExecutionSummary {
  input?: Record<string, unknown> | null;
  output?: Record<string, unknown> | null;
  workflow?: {
    id: string;
    name: string;
    description: string;
    version: number;
    nodes: DagNode[];
    edges: DagEdge[];
  };
  nodeExecutions: WorkflowNodeExecutionRecord[];
  logs: WorkflowExecutionLogRecord[];
}

export interface WorkflowScheduleRecord {
  id: string;
  workflowId: string;
  name: string;
  cronExpr: string;
  humanReadable?: string;
  timezone: string;
  enabled: boolean;
  inputPayload?: Record<string, unknown> | null;
  lastRunAt?: string | null;
  nextRunAt: string;
  lastStatus?: string | null;
  lastExecutionId?: string | null;
  runCount: number;
  workflow?: { id: string; name: string; status: string; version: number };
}

export interface WorkflowAnalyticsSummary {
  totalWorkflows: number;
  activeWorkflows: number;
  activeSchedules: number;
  totalExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  cancelledExecutions: number;
  pausedApprovals: number;
  successRate: number;
  avgDurationMs: number;
  totalTokens: number;
  totalCostUsd: number;
  nodeLatencyByKind: Array<{
    nodeKind: string;
    count: number;
    avgDurationMs: number;
    totalTokens: number;
    totalCostUsd: number;
  }>;
  recentExecutions: Array<{
    id: string;
    status: string;
    durationMs: number;
    tokensUsed: number;
    costUsd: number;
    startedAt: string;
    workflowId: string;
    workflow?: { name: string };
  }>;
}

async function wfRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    credentials: "include",
    cache: "no-store",
    ...init,
  });
  const body = (await res.json().catch(() => null)) as
    | { success?: boolean; error?: string; data?: T }
    | null;
  if (!res.ok || !body?.success) {
    throw new Error(body?.error ?? `Workflow API error (HTTP ${res.status})`);
  }
  return body.data as T;
}

export const listWorkflows = () => wfRequest<SavedWorkflow[]>("/api/workflows");

export const getWorkflow = (id: string) =>
  wfRequest<SavedWorkflow>(`/api/workflows/${encodeURIComponent(id)}`);

export const createWorkflow = (payload: {
  name: string;
  description?: string;
  status?: "ACTIVE" | "INACTIVE" | "DRAFT";
  nodes?: DagNode[];
  edges?: DagEdge[];
  inputSchema?: WorkflowFieldSchema | null;
  outputSchema?: WorkflowFieldSchema | null;
  changelog?: string;
}) =>
  wfRequest<SavedWorkflow>("/api/workflows", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const updateWorkflow = (
  id: string,
  payload: Partial<{
    name: string;
    description: string;
    status: "ACTIVE" | "INACTIVE" | "DRAFT";
    nodes: DagNode[];
    edges: DagEdge[];
    inputSchema: WorkflowFieldSchema | null;
    outputSchema: WorkflowFieldSchema | null;
    changelog: string;
  }>,
) =>
  wfRequest<SavedWorkflow>(`/api/workflows/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const deleteWorkflow = (id: string) =>
  authFetch(`/api/workflows/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  }).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Delete failed");
    }
  });

export const validateWorkflowGraph = (payload: {
  nodes: DagNode[];
  edges: DagEdge[];
  inputSchema?: WorkflowFieldSchema | null;
  sampleInput?: unknown;
}) =>
  wfRequest<DagValidationResult & { inputValidation: { valid: boolean; errors: string[] } }>(
    "/api/workflows/validate",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );

export const restoreWorkflowVersion = (workflowId: string, version: number) =>
  wfRequest<SavedWorkflow>(
    `/api/workflows/${encodeURIComponent(workflowId)}/versions/${version}/restore`,
    { method: "POST" },
  );

export const executeWorkflow = (
  workflowId: string,
  payload: { input?: Record<string, unknown>; triggerType?: string; wait?: boolean } = {},
) =>
  wfRequest<WorkflowExecutionDetail>(
    `/api/workflows/${encodeURIComponent(workflowId)}/execute`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );

export const listWorkflowExecutions = (params?: {
  workflowId?: string;
  status?: string;
  limit?: number;
}) => {
  const qs = new URLSearchParams();
  if (params?.workflowId) qs.set("workflowId", params.workflowId);
  if (params?.status) qs.set("status", params.status);
  if (params?.limit) qs.set("limit", String(params.limit));
  return wfRequest<WorkflowExecutionSummary[]>(
    `/api/workflows/executions${qs.toString() ? `?${qs.toString()}` : ""}`,
  );
};

export const getWorkflowExecution = (execId: string) =>
  wfRequest<WorkflowExecutionDetail>(`/api/workflows/executions/${encodeURIComponent(execId)}`);

export const cancelWorkflowExecutionApi = (execId: string) =>
  wfRequest<WorkflowExecutionDetail>(
    `/api/workflows/executions/${encodeURIComponent(execId)}/cancel`,
    { method: "POST" },
  );

export const retryWorkflowExecutionApi = (execId: string) =>
  wfRequest<WorkflowExecutionDetail>(
    `/api/workflows/executions/${encodeURIComponent(execId)}/retry`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wait: true }),
    },
  );

export const approveWorkflowExecutionApi = (
  execId: string,
  decision: "approve" | "reject",
  note?: string,
) =>
  wfRequest<WorkflowExecutionDetail>(
    `/api/workflows/executions/${encodeURIComponent(execId)}/approve`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note, wait: true }),
    },
  );

export const listWorkflowSchedules = () =>
  wfRequest<WorkflowScheduleRecord[]>("/api/workflows/schedules");

export const createWorkflowSchedule = (payload: {
  workflowId: string;
  name?: string;
  cronExpr: string;
  timezone?: string;
  enabled?: boolean;
  inputPayload?: Record<string, unknown>;
}) =>
  wfRequest<WorkflowScheduleRecord>("/api/workflows/schedules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const updateWorkflowSchedule = (
  scheduleId: string,
  payload: Partial<{
    name: string;
    cronExpr: string;
    timezone: string;
    enabled: boolean;
    inputPayload: Record<string, unknown>;
  }>,
) =>
  wfRequest<WorkflowScheduleRecord>(
    `/api/workflows/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );

export const deleteWorkflowSchedule = (scheduleId: string) =>
  authFetch(`/api/workflows/schedules/${encodeURIComponent(scheduleId)}`, {
    method: "DELETE",
    credentials: "include",
  }).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to delete schedule");
    }
  });

export const runDueSchedulesApi = (scheduleId?: string) =>
  wfRequest<{
    triggeredCount: number;
    triggered: Array<{
      scheduleId: string;
      workflowId: string;
      workflowName: string;
      executionId: string | null;
      status: string;
      error?: string;
    }>;
  }>("/api/workflows/schedules/run-due", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scheduleId ? { scheduleId, wait: true } : { wait: true }),
  });

export const getWorkflowAnalytics = () =>
  wfRequest<WorkflowAnalyticsSummary>("/api/workflows/analytics");

