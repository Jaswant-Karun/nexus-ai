export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  recalculateProjectProgress,
  recordProjectActivity,
  requireProjectAccess,
} from "@/lib/project-report-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const access = await requireProjectAccess(id, auth.user, "VIEWER");
  if (!access.ok) {
    return NextResponse.json({ success: false, error: access.error }, { status: access.status });
  }

  const tasks = await prisma.projectTask.findMany({
    where: { projectId: id, organizationId: auth.user.orgId },
    orderBy: [{ status: "asc" }, { position: "asc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ success: true, data: tasks });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "EDITOR");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = (await req.json()) as {
      title?: string;
      description?: string;
      status?: string;
      priority?: string;
      assigneeType?: string;
      assigneeName?: string;
      dueDate?: string;
      workflowExecutionId?: string;
      awseExecutionId?: string;
    };

    const title = body.title?.trim();
    if (!title) {
      return NextResponse.json({ success: false, error: "Task title is required" }, { status: 400 });
    }

    const status = ["TODO", "IN_PROGRESS", "REVIEW", "DONE"].includes(
      (body.status ?? "").toUpperCase(),
    )
      ? ((body.status ?? "TODO").toUpperCase() as "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE")
      : "TODO";

    const priority = ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(
      (body.priority ?? "").toUpperCase(),
    )
      ? ((body.priority ?? "MEDIUM").toUpperCase() as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
      : "MEDIUM";

    const count = await prisma.projectTask.count({ where: { projectId: id, status } });
    const parsedDue = body.dueDate ? new Date(body.dueDate) : null;

    const created = await prisma.projectTask.create({
      data: {
        projectId: id,
        organizationId: auth.user.orgId,
        title: title.slice(0, 240),
        description: body.description?.trim() ?? "",
        status,
        priority,
        assigneeType: body.assigneeType?.toUpperCase() === "AGENT" ? "AGENT" : "HUMAN",
        assigneeName: body.assigneeName?.trim() || auth.user.name || auth.user.email,
        dueDate: parsedDue && !Number.isNaN(parsedDue.getTime()) ? parsedDue : null,
        position: count,
        workflowExecutionId: body.workflowExecutionId?.trim() || null,
        awseExecutionId: body.awseExecutionId?.trim() || null,
        createdById: auth.user.sub,
      },
    });

    const progress = await recalculateProjectProgress(id);
    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "task.created",
      targetType: "task",
      targetId: created.id,
      summary: `Created task "${created.title}" (${created.status}, ${created.priority}).`,
      metadata: { progress },
    });

    return NextResponse.json({ success: true, data: created, progress }, { status: 201 });
  } catch (err) {
    console.error("[projects/[id]/tasks POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create task" }, { status: 500 });
  }
}
