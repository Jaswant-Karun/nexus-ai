import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import type { JWTPayload } from "@/lib/auth";
import { chat as completeWithFallback } from "@/lib/ai/nexus";
import { getServiceUrls } from "@/lib/backend-client";
import { prisma } from "@/lib/prisma";
import type { PdfReportMetric, PdfReportSection } from "@/lib/pdf-generator";

export type ProjectRole = "VIEWER" | "EDITOR" | "OWNER";

const ROLE_WEIGHT: Record<ProjectRole, number> = {
  VIEWER: 1,
  EDITOR: 2,
  OWNER: 3,
};

export interface ReportSectionInput {
  heading: string;
  content: string;
  metrics?: PdfReportMetric[];
}

export interface AwseExecutionPayload {
  problem?: string;
  domain?: string;
  complexity?: string;
  confidence?: number;
  validation_status?: string;
  understanding?: {
    objective?: string;
    constraints?: string[];
    expected_outcomes?: string[];
  };
  execution?: {
    execution_id?: string;
    status?: string;
    completed_nodes?: string[];
    failed_nodes?: string[];
    final_output?: string;
  };
  workflow?: Array<{
    id?: string;
    name?: string;
    kind?: string;
    status?: string;
    output?: string;
    duration_ms?: number;
    tokens_used?: number;
  }>;
  evidence?: Array<{
    title?: string;
    source?: string;
    relevance?: string;
  }>;
  explainability?: {
    workflow_summary?: string;
    decision_factors?: string[];
    validation_summary?: string;
  };
  quality_control?: {
    verdict?: string;
    critic?: { warnings?: string[]; assumptions?: string[] };
    recommendation?: { recommended_option?: string; rationale?: string; risks?: string[] };
  };
  report?: {
    title?: string;
    summary?: string;
    recommendation?: string;
    implementation_steps?: string[];
    cost_estimate?: unknown;
  };
}

export async function requireProjectAccess(
  projectId: string,
  user: JWTPayload,
  minRole: ProjectRole = "VIEWER",
) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId: user.orgId },
    include: {
      members: { select: { userId: true, role: true } },
    },
  });

  if (!project) {
    return { ok: false as const, status: 404, error: "Project not found" };
  }

  let effectiveRole: ProjectRole | null = null;
  if (project.ownerId === user.sub || user.role.toUpperCase() === "ADMIN") {
    effectiveRole = "OWNER";
  } else {
    const member = project.members.find((m) => m.userId === user.sub);
    if (member) {
      const normalized = member.role.toUpperCase();
      if (normalized === "OWNER" || normalized === "EDITOR" || normalized === "VIEWER") {
        effectiveRole = normalized;
      }
    }
  }

  if (!effectiveRole) {
    return { ok: false as const, status: 403, error: "Forbidden: not a member of this project" };
  }

  if (ROLE_WEIGHT[effectiveRole] < ROLE_WEIGHT[minRole]) {
    return {
      ok: false as const,
      status: 403,
      error: `Forbidden: ${minRole} access required on this project`,
    };
  }

  return { ok: true as const, project, role: effectiveRole };
}

export async function recordProjectActivity(params: {
  projectId: string;
  organizationId: string;
  actorId?: string | null;
  actorName: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.projectActivity.create({
      data: {
        projectId: params.projectId,
        organizationId: params.organizationId,
        actorId: params.actorId ?? null,
        actorName: params.actorName,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId ?? null,
        summary: params.summary,
        metadata: (params.metadata ?? undefined) as never,
      },
    });
  } catch (err) {
    console.error("[project-activity]", err);
  }
}

export async function recalculateProjectProgress(projectId: string): Promise<number> {
  const tasks = await prisma.projectTask.findMany({
    where: { projectId },
    select: { status: true },
  });
  if (tasks.length === 0) return 0;
  const doneCount = tasks.filter((t) => t.status === "DONE").length;
  const reviewCount = tasks.filter((t) => t.status === "REVIEW").length;
  const inProgressCount = tasks.filter((t) => t.status === "IN_PROGRESS").length;
  const weighted = doneCount * 100 + reviewCount * 75 + inProgressCount * 35;
  const progress = Math.min(100, Math.round(weighted / tasks.length));

  await prisma.project.update({
    where: { id: projectId },
    data: { progress },
  });
  return progress;
}

export async function fetchAwseExecutionFromUpstream(
  executionId: string,
  req?: NextRequest,
): Promise<AwseExecutionPayload | null> {
  const { coreApi } = getServiceUrls();
  const headers: Record<string, string> = { Accept: "application/json" };
  const authHeader = req?.headers.get("authorization");
  if (authHeader) headers.Authorization = authHeader;
  const cookieHeader = req?.headers.get("cookie");
  if (cookieHeader) headers.Cookie = cookieHeader;

  try {
    const res = await fetch(
      `${coreApi}/v1/orchestration/executions/${encodeURIComponent(executionId)}`,
      { headers, signal: AbortSignal.timeout(8_000) },
    );
    if (!res.ok) return null;
    const raw = (await res.json()) as { data?: AwseExecutionPayload } | AwseExecutionPayload;
    return "data" in raw && raw.data ? raw.data : (raw as AwseExecutionPayload);
  } catch {
    return null;
  }
}

export function normalizeSections(raw: unknown): ReportSectionInput[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => ({
      heading: String(item.heading ?? "Section").trim(),
      content: String(item.content ?? "").trim(),
      ...(Array.isArray(item.metrics)
        ? {
            metrics: item.metrics
              .filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null)
              .map((m) => ({
                label: String(m.label ?? "").trim(),
                value: String(m.value ?? "").trim(),
                ...(m.trend ? { trend: String(m.trend) } : {}),
              })),
          }
        : {}),
    }));
}

export function sectionsToMarkdown(
  title: string,
  summary: string,
  sections: ReportSectionInput[],
): string {
  const parts: string[] = [`# ${title}`];
  if (summary.trim()) {
    parts.push("", "## Executive Summary", "", summary.trim());
  }
  for (const sec of sections) {
    parts.push("", `## ${sec.heading}`);
    if (sec.content.trim()) {
      parts.push("", sec.content.trim());
    }
    if (sec.metrics && sec.metrics.length > 0) {
      parts.push("");
      for (const m of sec.metrics) {
        parts.push(`- **${m.label}**: ${m.value}${m.trend ? ` (${m.trend})` : ""}`);
      }
    }
  }
  return parts.join("\n");
}

export function buildReportFromAwseExecution(awse: AwseExecutionPayload): {
  title: string;
  type: string;
  summary: string;
  sections: PdfReportSection[];
  tags: string[];
  implementationSteps: string[];
  contentMarkdown: string;
} {
  const title =
    awse.report?.title?.trim() ||
    (awse.problem ? `AWSE Solution Report: ${awse.problem.slice(0, 72)}` : "AWSE Execution Report");
  const summary =
    awse.report?.summary?.trim() ||
    awse.explainability?.workflow_summary?.trim() ||
    awse.execution?.final_output?.slice(0, 350) ||
    "Adaptive multi-agent orchestration report.";

  const workflowNodes = awse.workflow ?? [];
  const completedCount =
    awse.execution?.completed_nodes?.length ??
    workflowNodes.filter((n) => n.status?.toLowerCase() === "completed").length;
  const totalTokens = workflowNodes.reduce((acc, n) => acc + (n.tokens_used ?? 0), 0);

  const sections: PdfReportSection[] = [
    {
      heading: "Problem Framing & Domain Analysis",
      content: [
        awse.understanding?.objective ? `Objective: ${awse.understanding.objective}` : "",
        awse.problem ? `Prompt: ${awse.problem}` : "",
        awse.understanding?.constraints?.length
          ? `Constraints: ${awse.understanding.constraints.join("; ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      metrics: [
        { label: "Domain", value: awse.domain ?? "General" },
        { label: "Complexity", value: awse.complexity ?? "medium" },
        { label: "Confidence", value: `${awse.confidence ?? 0}%` },
        { label: "Validation", value: awse.validation_status ?? "pending" },
      ],
    },
    {
      heading: "Multi-Agent Workflow Telemetry",
      content: workflowNodes.length
        ? workflowNodes
            .map(
              (n) =>
                `* ${n.name ?? n.id} (${n.kind ?? "agent"}) — ${n.status ?? "completed"} (${n.duration_ms ?? 0}ms, ${n.tokens_used ?? 0} tokens)`,
            )
            .join("\n")
        : awse.execution?.final_output ?? "No individual agent stage records returned.",
      metrics: [
        { label: "Completed Stages", value: `${completedCount}/${workflowNodes.length}` },
        { label: "Total Tokens", value: String(totalTokens) },
        { label: "Execution Status", value: awse.execution?.status ?? "completed" },
      ],
    },
  ];

  const recText =
    awse.report?.recommendation ||
    awse.quality_control?.recommendation?.rationale ||
    awse.quality_control?.recommendation?.recommended_option ||
    "";
  if (recText || awse.report?.implementation_steps?.length) {
    sections.push({
      heading: "Recommendations & Implementation Plan",
      content: [
        recText,
        awse.report?.implementation_steps?.length
          ? awse.report.implementation_steps.map((s, idx) => `${idx + 1}. ${s}`).join("\n")
          : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    });
  }

  if (awse.evidence?.length) {
    sections.push({
      heading: "Evidence & Source Provenance",
      content: awse.evidence
        .map((e) => `* ${e.title ?? "Source"} (${e.source ?? "internal"}) — ${e.relevance ?? ""}`)
        .join("\n"),
    });
  }

  const tags = Array.from(
    new Set(
      ["awse", awse.domain ?? "", awse.complexity ?? ""]
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  return {
    title,
    type: "AWSE Execution",
    summary,
    sections,
    tags,
    implementationSteps: awse.report?.implementation_steps ?? [],
    contentMarkdown: sectionsToMarkdown(title, summary, sections),
  };
}

export async function synthesizeReportContent(params: {
  title: string;
  type: string;
  prompt?: string;
  summary?: string;
  projectId?: string | null;
  organizationId: string;
  awsePayload?: AwseExecutionPayload | null;
  workflowExecutionId?: string | null;
  model?: string;
}): Promise<{
  summary: string;
  sections: ReportSectionInput[];
  contentMarkdown: string;
  tags: string[];
  metadata: Record<string, unknown>;
}> {
  if (params.awsePayload) {
    const built = buildReportFromAwseExecution(params.awsePayload);
    return {
      summary: params.summary?.trim() || built.summary,
      sections: built.sections,
      contentMarkdown: built.contentMarkdown,
      tags: built.tags,
      metadata: {
        synthesizedBy: "awse_execution",
        awseConfidence: params.awsePayload.confidence ?? null,
        awseDomain: params.awsePayload.domain ?? null,
      },
    };
  }

  // Gather real grounded metrics from PostgreSQL scoped strictly by orgId (and projectId if given)
  const [project, wfRuns, docCount, taskStats] = await Promise.all([
    params.projectId
      ? prisma.project.findFirst({
          where: { id: params.projectId, organizationId: params.organizationId },
          select: { id: true, name: true, status: true, progress: true, description: true },
        })
      : Promise.resolve(null),
    prisma.workflowExecution.findMany({
      where: {
        organizationId: params.organizationId,
        ...(params.projectId ? { projectId: params.projectId } : {}),
        ...(params.workflowExecutionId ? { id: params.workflowExecutionId } : {}),
      },
      orderBy: { startedAt: "desc" },
      take: 15,
      select: {
        id: true,
        status: true,
        durationMs: true,
        tokensUsed: true,
        costUsd: true,
        workflow: { select: { name: true } },
      },
    }),
    prisma.knowledgeDocument.count({
      where: {
        organizationId: params.organizationId,
        ...(params.projectId ? { projectId: params.projectId } : {}),
      },
    }),
    params.projectId
      ? prisma.projectTask.groupBy({
          by: ["status"],
          where: { projectId: params.projectId, organizationId: params.organizationId },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const completedWf = wfRuns.filter((r) => r.status === "COMPLETED").length;
  const totalTokens = wfRuns.reduce((sum, r) => sum + r.tokensUsed, 0);
  const totalCost = wfRuns.reduce((sum, r) => sum + r.costUsd, 0);
  const avgLatency =
    wfRuns.length > 0
      ? Math.round(wfRuns.reduce((sum, r) => sum + r.durationMs, 0) / wfRuns.length)
      : 0;

  const taskSummaryLine =
    taskStats.length > 0
      ? taskStats.map((t) => `${t.status}: ${t._count._all}`).join(", ")
      : "No linked project tasks recorded yet";

  const metricsContext = {
    project,
    documentsIndexed: docCount,
    workflowExecutionsSampled: wfRuns.length,
    completedWorkflowExecutions: completedWf,
    avgWorkflowLatencyMs: avgLatency,
    totalTokensUsed: totalTokens,
    totalCostUsd: Number(totalCost.toFixed(4)),
    taskBreakdown: taskSummaryLine,
  };

  if (params.prompt?.trim()) {
    try {
      const aiRes = await completeWithFallback({
        model: params.model?.trim() || "auto",
        responseFormat: "json",
        systemPrompt:
          "You are the NEXUS AI Reporting Analyst. Generate a concise structured intelligence report strictly grounded in the provided JSON telemetry. Do not invent numbers. Return JSON matching { \"summary\": string, \"sections\": [{ \"heading\": string, \"content\": string }] }.",
        messages: [
          {
            role: "user",
            content: `Report Title: ${params.title}\nReport Type: ${params.type}\nFocus Instructions: ${params.prompt}\n\nVerified Database Telemetry:\n${JSON.stringify(metricsContext, null, 2)}`,
          },
        ],
        timeoutMs: 25_000,
      });

      const parsed = JSON.parse(aiRes.content) as {
        summary?: string;
        sections?: unknown[];
      };
      const sections = normalizeSections(parsed.sections);
      if (sections.length > 0) {
        const finalSummary = parsed.summary?.trim() || params.summary?.trim() || params.prompt.trim();
        return {
          summary: finalSummary,
          sections,
          contentMarkdown: sectionsToMarkdown(params.title, finalSummary, sections),
          tags: [params.type.toLowerCase(), project ? "project-report" : "org-report"],
          metadata: {
            synthesizedBy: aiRes.model,
            provider: aiRes.provider,
            tokensUsed: aiRes.usage.totalTokens,
            telemetrySnapshot: metricsContext,
          },
        };
      }
    } catch {
      // Fall back to deterministic database telemetry summary below
    }
  }

  const fallbackSummary =
    params.summary?.trim() ||
    (project
      ? `Operational report for "${project.name}" (${project.status}, ${project.progress}% complete) grounded in ${wfRuns.length} workflow run(s) and ${docCount} document(s).`
      : `Organizational telemetry report covering ${wfRuns.length} workflow execution(s) and ${docCount} indexed document(s).`);

  const sections: ReportSectionInput[] = [
    {
      heading: "Workspace Telemetry Overview",
      content: project
        ? `Project "${project.name}" is currently "${project.status}" (${project.progress}% progress). Task breakdown: ${taskSummaryLine}.`
        : `Organization execution metrics across ${wfRuns.length} recent workflow runs. ${params.prompt?.trim() ?? ""}`,
      metrics: [
        { label: "Workflow Runs", value: String(wfRuns.length) },
        { label: "Completed Runs", value: String(completedWf) },
        { label: "Avg Run Latency", value: `${avgLatency}ms` },
        { label: "Total Tokens", value: String(totalTokens) },
        { label: "Indexed Docs", value: String(docCount) },
      ],
    },
  ];

  if (wfRuns.length > 0) {
    sections.push({
      heading: "Recent Execution Breakdown",
      content: wfRuns
        .slice(0, 8)
        .map(
          (r) =>
            `* ${r.workflow.name} (${r.id.slice(0, 10)}): ${r.status} in ${r.durationMs}ms (${r.tokensUsed} tokens)`,
        )
        .join("\n"),
    });
  }

  return {
    summary: fallbackSummary,
    sections,
    contentMarkdown: sectionsToMarkdown(params.title, fallbackSummary, sections),
    tags: [params.type.toLowerCase()],
    metadata: {
      synthesizedBy: "database_telemetry",
      telemetrySnapshot: metricsContext,
    },
  };
}

export async function requireReportAccess(
  reportId: string,
  user: JWTPayload,
  minAccess: "VIEW" | "EDIT" | "OWNER" = "VIEW",
) {
  const report = await prisma.report.findUnique({
    where: { id: reportId },
    include: {
      author: { select: { id: true, name: true, email: true } },
      project: {
        select: {
          id: true,
          name: true,
          ownerId: true,
          members: { select: { userId: true, role: true } },
        },
      },
      shares: {
        where: { revokedAt: null },
      },
    },
  });

  if (!report) {
    return { ok: false as const, status: 404, error: "Report not found" };
  }

  const isOrgMatch = report.organizationId === user.orgId;
  const isAuthorOrAdmin =
    isOrgMatch && (report.authorId === user.sub || user.role.toUpperCase() === "ADMIN");

  if (isAuthorOrAdmin) {
    return { ok: true as const, report, accessLevel: "OWNER" as const };
  }

  // Check project membership if attached to a project in the user's org
  if (isOrgMatch && report.project) {
    const member = report.project.members.find((m) => m.userId === user.sub);
    if (report.project.ownerId === user.sub || member?.role === "OWNER") {
      return { ok: true as const, report, accessLevel: "OWNER" as const };
    }
    if (member?.role === "EDITOR") {
      const allowed = minAccess !== "OWNER";
      return allowed
        ? { ok: true as const, report, accessLevel: "EDIT" as const }
        : { ok: false as const, status: 403, error: "Owner access required" };
    }
    if (member?.role === "VIEWER") {
      return minAccess === "VIEW"
        ? { ok: true as const, report, accessLevel: "VIEW" as const }
        : { ok: false as const, status: 403, error: "Edit access required" };
    }
  }

  // Check explicit ReportShare grants
  const now = new Date();
  const activeShare = report.shares.find(
    (s) =>
      (!s.expiresAt || s.expiresAt > now) &&
      (s.sharedWithUserId === user.sub ||
        (s.sharedWithEmail && s.sharedWithEmail.toLowerCase() === user.email.toLowerCase())),
  );

  if (activeShare) {
    const level = activeShare.accessLevel.toUpperCase() === "EDIT" ? "EDIT" : "VIEW";
    if (minAccess === "OWNER" || (minAccess === "EDIT" && level !== "EDIT")) {
      return { ok: false as const, status: 403, error: `Forbidden: ${minAccess} permission required` };
    }
    return { ok: true as const, report, accessLevel: level as "VIEW" | "EDIT" };
  }

  // Same organization non-project reports are viewable by org members, editable only by author/admin
  if (isOrgMatch && !report.projectId && minAccess === "VIEW") {
    return { ok: true as const, report, accessLevel: "VIEW" as const };
  }

  return { ok: false as const, status: 403, error: "Forbidden: you do not have access to this report" };
}

export function generateShareToken(): string {
  return `rep_${crypto.randomBytes(18).toString("hex")}`;
}
