import { authFetch } from "@/lib/auth-fetch";

export interface ProjectSummary {
  id: string;
  name: string;
  desc: string;
  description: string;
  status: string;
  progress: number;
  tags: string[];
  dueDate?: string | null;
  tasksCount: number;
  memoriesCount: number;
  membersCount: number;
  conversationsCount: number;
  documentsCount: number;
  workflowsCount: number;
  executionsCount: number;
  reportsCount: number;
  members: string[];
  role: "OWNER" | "EDITOR" | "VIEWER";
  ownerId: string;
  updated: string;
  updatedAt: string;
  createdAt: string;
}

export interface ProjectTaskItem {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE";
  priority: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  assigneeType: string;
  assigneeName?: string | null;
  dueDate?: string | null;
  position: number;
  workflowExecutionId?: string | null;
  awseExecutionId?: string | null;
  createdAt: string;
  updatedAt: string;
  project?: { id: string; name: string };
}

export interface ProjectActivityItem {
  id: string;
  projectId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  createdAt: string;
}

export interface ProjectMemberItem {
  id: string;
  userId: string;
  role: "OWNER" | "EDITOR" | "VIEWER";
  createdAt: string;
  user: { id: string; name: string; email: string; role: string };
}

export interface ProjectDetail extends ProjectSummary {
  myRole: "OWNER" | "EDITOR" | "VIEWER";
  owner: { id: string; name: string; email: string };
  members: ProjectMemberItem[] & string[];
  tasks: ProjectTaskItem[];
  conversations: Array<{
    id: string;
    title: string;
    model?: string | null;
    lastMessageAt: string;
    _count: { messages: number };
  }>;
  documents: Array<{
    id: string;
    title: string;
    mimeType: string;
    status: string;
    chunkCount: number;
    sizeBytes: number;
    createdAt: string;
  }>;
  storageFiles: Array<{
    id: string;
    name: string;
    mimeType: string;
    category: string;
    sizeBytes: number;
    createdAt: string;
  }>;
  workflows: Array<{
    id: string;
    name: string;
    status: string;
    version: number;
    updatedAt: string;
  }>;
  executions: Array<{
    id: string;
    workflowId: string;
    status: string;
    triggerType: string;
    completedNodes: number;
    totalNodes: number;
    durationMs: number;
    startedAt: string;
    workflow: { name: string };
  }>;
  memories: Array<{
    id: string;
    scope: string;
    key?: string | null;
    content: string;
    importance: number;
    approved: boolean;
    updatedAt: string;
  }>;
  reports: ReportSummary[];
  activities: ProjectActivityItem[];
  settings?: Record<string, unknown> | null;
}

export interface ReportSection {
  heading: string;
  content: string;
  metrics?: Array<{ label: string; value: string; trend?: string }>;
}

export interface ReportSummary {
  id: string;
  title: string;
  type: string;
  status: "DRAFT" | "PUBLISHED" | "VERIFIED" | "ARCHIVED";
  summary: string;
  tags: string[];
  version: number;
  projectId?: string | null;
  projectName?: string | null;
  authorId: string;
  author: string;
  awseExecutionId?: string | null;
  workflowExecutionId?: string | null;
  date: string;
  createdAt: string;
  updatedAt: string;
  versionsCount?: number;
  sharesCount?: number;
}

export interface ReportVersionItem {
  id: string;
  reportId: string;
  version: number;
  title: string;
  summary: string;
  contentMarkdown: string;
  sections?: ReportSection[];
  changelog?: string | null;
  createdAt: string;
  createdBy?: { name: string; email: string };
}

export interface ReportShareItem {
  id: string;
  reportId: string;
  sharedWithEmail?: string | null;
  accessLevel: "VIEW" | "EDIT";
  shareToken?: string | null;
  isPublicLink: boolean;
  expiresAt?: string | null;
  createdAt: string;
  shareUrl?: string | null;
  sharedWithUser?: { id: string; name: string; email: string } | null;
}

export interface ReportDetail extends ReportSummary {
  contentMarkdown: string;
  sections: ReportSection[];
  authorName: string;
  myAccessLevel: "OWNER" | "EDIT" | "VIEW";
  versions: ReportVersionItem[];
  shares: ReportShareItem[];
  metadata?: Record<string, unknown> | null;
}

async function apiReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(url, {
    credentials: "include",
    cache: "no-store",
    ...init,
  });
  const body = (await res.json().catch(() => null)) as
    | { success?: boolean; error?: string; data?: T }
    | null;
  if (!res.ok || !body?.success) {
    throw new Error(body?.error ?? `API error (HTTP ${res.status})`);
  }
  return body.data as T;
}

export const listProjects = (params?: { q?: string; status?: string }) => {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  return apiReq<ProjectSummary[]>(`/api/projects${qs.toString() ? `?${qs.toString()}` : ""}`);
};

export const getProject = (id: string) =>
  apiReq<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`);

export const createProject = (payload: {
  name: string;
  description?: string;
  status?: string;
  tags?: string[];
  dueDate?: string;
  implementationSteps?: string[];
  awseExecutionId?: string;
  awsePayload?: unknown;
}) =>
  apiReq<ProjectSummary>("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const updateProject = (
  id: string,
  payload: Partial<{
    name: string;
    description: string;
    status: string;
    progress: number;
    tags: string[];
    dueDate: string | null;
    settings: Record<string, unknown>;
  }>,
) =>
  apiReq<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const deleteProject = (id: string) =>
  authFetch(`/api/projects/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  }).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to delete project");
    }
  });

export const listAllProjectTasks = (params?: { projectId?: string; status?: string; q?: string }) => {
  const qs = new URLSearchParams();
  if (params?.projectId) qs.set("projectId", params.projectId);
  if (params?.status) qs.set("status", params.status);
  if (params?.q) qs.set("q", params.q);
  return apiReq<ProjectTaskItem[]>(`/api/projects/tasks${qs.toString() ? `?${qs.toString()}` : ""}`);
};

export const createProjectTask = (
  projectId: string,
  payload: {
    title: string;
    description?: string;
    status?: ProjectTaskItem["status"];
    priority?: ProjectTaskItem["priority"];
    assigneeType?: "HUMAN" | "AGENT";
    assigneeName?: string;
    dueDate?: string;
  },
) =>
  apiReq<ProjectTaskItem>(`/api/projects/${encodeURIComponent(projectId)}/tasks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const updateProjectTask = (
  projectId: string,
  taskId: string,
  payload: Partial<ProjectTaskItem>,
) =>
  apiReq<ProjectTaskItem>(
    `/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );

export const deleteProjectTask = (projectId: string, taskId: string) =>
  authFetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
    credentials: "include",
  }).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to delete task");
    }
  });

export const addProjectMember = (
  projectId: string,
  email: string,
  role: "OWNER" | "EDITOR" | "VIEWER" = "EDITOR",
) =>
  apiReq<ProjectMemberItem>(`/api/projects/${encodeURIComponent(projectId)}/members`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, role }),
  });

export const removeProjectMember = (projectId: string, userId: string) =>
  authFetch(
    `/api/projects/${encodeURIComponent(projectId)}/members?userId=${encodeURIComponent(userId)}`,
    { method: "DELETE", credentials: "include" },
  ).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to remove member");
    }
  });

export const linkProjectAsset = (
  projectId: string,
  payload: {
    type: "conversation" | "document" | "storageFile" | "workflow" | "execution" | "awse" | "memory";
    targetId?: string;
    unlink?: boolean;
    awsePayload?: unknown;
    content?: string;
    key?: string;
  },
) =>
  apiReq<unknown>(`/api/projects/${encodeURIComponent(projectId)}/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

// ─── Reports Client API ──────────────────────────────────────────────────────

export const listReports = (params?: {
  q?: string;
  type?: string;
  status?: string;
  projectId?: string;
  archived?: boolean;
}) => {
  const qs = new URLSearchParams();
  if (params?.q) qs.set("q", params.q);
  if (params?.type && params.type !== "all") qs.set("type", params.type);
  if (params?.status && params.status !== "ALL") qs.set("status", params.status);
  if (params?.projectId) qs.set("projectId", params.projectId);
  if (params?.archived !== undefined) qs.set("archived", String(params.archived));
  return apiReq<ReportSummary[]>(`/api/reports${qs.toString() ? `?${qs.toString()}` : ""}`);
};

export const getReport = (id: string) =>
  apiReq<ReportDetail>(`/api/reports/${encodeURIComponent(id)}`);

export const createReport = (payload: {
  title: string;
  type?: string;
  status?: ReportSummary["status"];
  summary?: string;
  contentMarkdown?: string;
  sections?: ReportSection[];
  tags?: string[];
  projectId?: string | null;
  prompt?: string;
  awseExecutionId?: string | null;
  awsePayload?: unknown;
  workflowExecutionId?: string | null;
}) =>
  apiReq<ReportDetail>("/api/reports", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const updateReport = (
  id: string,
  payload: Partial<{
    title: string;
    type: string;
    status: ReportSummary["status"];
    summary: string;
    contentMarkdown: string;
    sections: ReportSection[];
    tags: string[];
    changelog: string;
  }>,
) =>
  apiReq<ReportDetail>(`/api/reports/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const deleteReport = (id: string) =>
  authFetch(`/api/reports/${encodeURIComponent(id)}`, {
    method: "DELETE",
    credentials: "include",
  }).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to delete report");
    }
  });

export const restoreReportVersion = (reportId: string, version: number) =>
  apiReq<ReportDetail>(
    `/api/reports/${encodeURIComponent(reportId)}/versions/${version}/restore`,
    { method: "POST" },
  );

export const createReportShare = (
  reportId: string,
  payload: {
    email?: string;
    accessLevel?: "VIEW" | "EDIT";
    isPublicLink?: boolean;
    expiresInHours?: number;
  },
) =>
  apiReq<ReportShareItem>(`/api/reports/${encodeURIComponent(reportId)}/share`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

export const revokeReportShare = (reportId: string, shareId: string) =>
  authFetch(
    `/api/reports/${encodeURIComponent(reportId)}/share?shareId=${encodeURIComponent(shareId)}`,
    { method: "DELETE", credentials: "include" },
  ).then(async (res) => {
    if (!res.ok) {
      const b = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(b.error ?? "Failed to revoke share");
    }
  });

export async function downloadReportExport(
  reportId: string,
  format: "pdf" | "md" | "json" = "pdf",
  filename?: string,
  shareToken?: string,
) {
  const qs = new URLSearchParams({ format });
  if (shareToken) qs.set("shareToken", shareToken);
  const res = await authFetch(
    `/api/reports/${encodeURIComponent(reportId)}/export?${qs.toString()}`,
    { credentials: "include" },
  );
  if (!res.ok) {
    throw new Error(`Export failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? `nexus-report-${reportId.slice(0, 8)}.${format}`;
  a.click();
  URL.revokeObjectURL(url);
}
