export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  recalculateProjectProgress,
  recordProjectActivity,
  requireProjectAccess,
} from "@/lib/project-report-service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id, taskId } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "EDITOR");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const existing = await prisma.projectTask.findFirst({
      where: { id: taskId, projectId: id, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Task not found" }, { status: 404 });
    }

    const body = (await req.json()) as {
      title?: string;
      description?: string;
      status?: string;
      priority?: string;
      assigneeType?: string;
      assigneeName?: string;
      dueDate?: string | null;
      position?: number;
    };

    const nextStatus =
      body.status && ["TODO", "IN_PROGRESS", "REVIEW", "DONE"].includes(body.status.toUpperCase())
        ? (body.status.toUpperCase() as "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE")
        : undefined;

    const nextPriority =
      body.priority && ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(body.priority.toUpperCase())
        ? (body.priority.toUpperCase() as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
        : undefined;

    const updated = await prisma.projectTask.update({
      where: { id: taskId },
      data: {
        ...(body.title?.trim() ? { title: body.title.trim().slice(0, 240) } : {}),
        ...(body.description !== undefined ? { description: body.description.trim() } : {}),
        ...(nextStatus ? { status: nextStatus } : {}),
        ...(nextPriority ? { priority: nextPriority } : {}),
        ...(body.assigneeType
          ? { assigneeType: body.assigneeType.toUpperCase() === "AGENT" ? "AGENT" : "HUMAN" }
          : {}),
        ...(body.assigneeName !== undefined ? { assigneeName: body.assigneeName.trim() } : {}),
        ...(typeof body.position === "number" ? { position: Math.max(0, Math.round(body.position)) } : {}),
      },
    });

    const progress = await recalculateProjectProgress(id);
    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "task.updated",
      targetType: "task",
      targetId: updated.id,
      summary: `Updated task "${updated.title}" -> ${updated.status} (${updated.priority}).`,
      metadata: { progress },
    });

    return NextResponse.json({ success: true, data: updated, progress });
  } catch (err) {
    console.error("[projects/[id]/tasks/[taskId] PATCH]", err);
    return NextResponse.json({ success: false, error: "Failed to update task" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id, taskId } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "EDITOR");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const existing = await prisma.projectTask.findFirst({
      where: { id: taskId, projectId: id, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Task not found" }, { status: 404 });
    }

    await prisma.projectTask.delete({ where: { id: taskId } });
    const progress = await recalculateProjectProgress(id);
    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "task.deleted",
      targetType: "task",
      targetId: taskId,
      summary: `Removed task "${existing.title}".`,
      metadata: { progress },
    });

    return NextResponse.json({ success: true, deleted: true, progress });
  } catch (err) {
    console.error("[projects/[id]/tasks/[taskId] DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete task" }, { status: 500 });
  }
}
