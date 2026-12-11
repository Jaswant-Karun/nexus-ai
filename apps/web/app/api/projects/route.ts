export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import {
  buildReportFromAwseExecution,
  fetchAwseExecutionFromUpstream,
  recalculateProjectProgress,
  recordProjectActivity,
  type AwseExecutionPayload,
} from "@/lib/project-report-service";

function formatProject(
  p: {
    id: string;
    name: string;
    description: string;
    status: string;
    progress: number;
    tags: string[];
    dueDate: Date | null;
    settings: unknown;
    organizationId: string;
    ownerId: string;
    createdAt: Date;
    updatedAt: Date;
    owner?: { name: string | null; email: string };
    members?: Array<{ role: string; userId: string; user?: { name: string | null; email: string } }>;
    _count?: {
      memories?: number;
      members?: number;
      tasks?: number;
      conversations?: number;
      documents?: number;
      workflows?: number;
      executions?: number;
      reports?: number;
    };
  },
  currentUserId: string,
) {
  const memberNames = (p.members ?? []).map((m) => m.user?.name || m.user?.email || m.userId);
  const myMembership = (p.members ?? []).find((m) => m.userId === currentUserId);
  const myRole = p.ownerId === currentUserId ? "OWNER" : myMembership?.role ?? "VIEWER";

  return {
    id: p.id,
    name: p.name,
    desc: p.description,
    description: p.description,
    status: p.status,
    progress: p.progress,
    tags: p.tags ?? [],
    dueDate: p.dueDate ? p.dueDate.toISOString() : null,
    settings: p.settings ?? {},
    tasksCount: p._count?.tasks ?? 0,
    memoriesCount: p._count?.memories ?? 0,
    membersCount: p._count?.members ?? memberNames.length,
    conversationsCount: p._count?.conversations ?? 0,
    documentsCount: p._count?.documents ?? 0,
    workflowsCount: p._count?.workflows ?? 0,
    executionsCount: p._count?.executions ?? 0,
    reportsCount: p._count?.reports ?? 0,
    members: memberNames.length > 0 ? memberNames : [p.owner?.name || p.owner?.email || "Owner"],
    role: myRole,
    organizationId: p.organizationId,
    ownerId: p.ownerId,
    updated: p.updatedAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    createdAt: p.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const sp = req.nextUrl.searchParams;
    const q = sp.get("q")?.trim() ?? "";
    const statusFilter = sp.get("status")?.trim() ?? "";

    const projects = await prisma.project.findMany({
      where: {
        organizationId: auth.user.orgId,
        OR: [{ ownerId: auth.user.sub }, { members: { some: { userId: auth.user.sub } } }],
        ...(statusFilter && statusFilter.toLowerCase() !== "all"
          ? { status: { equals: statusFilter, mode: "insensitive" } }
          : {}),
        ...(q
          ? {
              AND: [
                {
                  OR: [
                    { name: { contains: q, mode: "insensitive" } },
                    { description: { contains: q, mode: "insensitive" } },
                  ],
                },
              ],
            }
          : {}),
      },
      include: {
        owner: { select: { name: true, email: true } },
        members: {
          include: { user: { select: { name: true, email: true } } },
        },
        _count: {
          select: {
            memories: true,
            members: true,
            tasks: true,
            conversations: true,
            documents: true,
            workflows: true,
            executions: true,
            reports: true,
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      data: projects.map((p) => formatProject(p, auth.user.sub)),
    });
  } catch (err) {
    console.error("[projects GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load projects" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      name?: string;
      desc?: string;
      description?: string;
      status?: string;
      progress?: number;
      tags?: string[];
      dueDate?: string;
      settings?: Record<string, unknown>;
      tasks?: Array<{ title: string; priority?: string; assigneeName?: string; assigneeType?: string }>;
      implementationSteps?: string[];
      awseExecutionId?: string;
      awsePayload?: AwseExecutionPayload;
    };

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ success: false, error: "Project name is required" }, { status: 400 });
    }

    let resolvedAwse = body.awsePayload ?? null;
    if (!resolvedAwse && body.awseExecutionId?.trim()) {
      resolvedAwse = await fetchAwseExecutionFromUpstream(body.awseExecutionId.trim(), req);
    }

    const awseReport = resolvedAwse ? buildReportFromAwseExecution(resolvedAwse) : null;
    const rawTasks: Array<{ title: string; priority?: string; assigneeName?: string; assigneeType?: string }> = [
      ...(Array.isArray(body.tasks) ? body.tasks : []),
      ...(Array.isArray(body.implementationSteps)
        ? body.implementationSteps.map((s) => ({ title: s, priority: "MEDIUM", assigneeType: "AGENT" }))
        : []),
      ...(awseReport?.implementationSteps.length && !body.implementationSteps?.length
        ? awseReport.implementationSteps.map((s) => ({
            title: s,
            priority: "HIGH",
            assigneeName: "AWSE Orchestrator",
            assigneeType: "AGENT",
          }))
        : []),
    ].filter((t) => typeof t.title === "string" && t.title.trim().length > 0);

    const parsedDue = body.dueDate ? new Date(body.dueDate) : null;

    const created = await prisma.project.create({
      data: {
        name,
        description: (body.description ?? body.desc ?? "").trim(),
        status: body.status?.trim() || "Active",
        progress:
          typeof body.progress === "number"
            ? Math.max(0, Math.min(100, Math.round(body.progress)))
            : 0,
        tags: Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean) : [],
        dueDate: parsedDue && !Number.isNaN(parsedDue.getTime()) ? parsedDue : null,
        settings: (body.settings ?? undefined) as never,
        organizationId: auth.user.orgId,
        ownerId: auth.user.sub,
        members: {
          create: {
            userId: auth.user.sub,
            role: "OWNER",
          },
        },
        ...(rawTasks.length > 0
          ? {
              tasks: {
                create: rawTasks.map((t, idx) => ({
                  organizationId: auth.user.orgId,
                  title: t.title.trim().slice(0, 240),
                  status: "TODO",
                  priority: ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(
                    (t.priority ?? "").toUpperCase(),
                  )
                    ? ((t.priority ?? "MEDIUM").toUpperCase() as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
                    : "MEDIUM",
                  assigneeType: t.assigneeType?.toUpperCase() === "AGENT" ? "AGENT" : "HUMAN",
                  assigneeName: t.assigneeName?.trim() || auth.user.name || auth.user.email,
                  position: idx,
                  awseExecutionId: body.awseExecutionId?.trim() || null,
                  createdById: auth.user.sub,
                })),
              },
            }
          : {}),
      },
      include: {
        owner: { select: { name: true, email: true } },
        members: {
          include: { user: { select: { name: true, email: true } } },
        },
        _count: {
          select: {
            memories: true,
            members: true,
            tasks: true,
            conversations: true,
            documents: true,
            workflows: true,
            executions: true,
            reports: true,
          },
        },
      },
    });

    if (awseReport) {
      await prisma.report.create({
        data: {
          title: awseReport.title,
          type: awseReport.type,
          status: "PUBLISHED",
          summary: awseReport.summary,
          contentMarkdown: awseReport.contentMarkdown,
          sections: awseReport.sections as never,
          tags: awseReport.tags,
          version: 1,
          projectId: created.id,
          organizationId: auth.user.orgId,
          authorId: auth.user.sub,
          awseExecutionId:
            body.awseExecutionId?.trim() || resolvedAwse?.execution?.execution_id || null,
          metadata: { importedOnProjectCreate: true } as never,
          versions: {
            create: {
              version: 1,
              title: awseReport.title,
              summary: awseReport.summary,
              contentMarkdown: awseReport.contentMarkdown,
              sections: awseReport.sections as never,
              changelog: "Imported from AWSE execution on project creation",
              createdById: auth.user.sub,
            },
          },
        },
      });
    }

    if (rawTasks.length > 0) {
      await recalculateProjectProgress(created.id);
    }

    await recordProjectActivity({
      projectId: created.id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "project.created",
      targetType: "project",
      targetId: created.id,
      summary: `Created project "${created.name}"${rawTasks.length ? ` with ${rawTasks.length} initial task(s)` : ""}.`,
    });

    return NextResponse.json({ success: true, data: formatProject(created, auth.user.sub) }, { status: 201 });
  } catch (err) {
    console.error("[projects POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create project" }, { status: 500 });
  }
}
