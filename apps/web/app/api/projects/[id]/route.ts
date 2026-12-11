export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { recordProjectActivity, requireProjectAccess } from "@/lib/project-report-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "VIEWER");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const project = await prisma.project.findFirst({
      where: { id, organizationId: auth.user.orgId },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        members: {
          include: { user: { select: { id: true, name: true, email: true, role: true } } },
          orderBy: { createdAt: "asc" },
        },
        tasks: {
          orderBy: [{ status: "asc" }, { position: "asc" }, { createdAt: "desc" }],
        },
        conversations: {
          where: { archived: false },
          orderBy: { lastMessageAt: "desc" },
          take: 25,
          select: {
            id: true,
            title: true,
            model: true,
            lastMessageAt: true,
            _count: { select: { messages: true } },
          },
        },
        documents: {
          orderBy: { updatedAt: "desc" },
          take: 25,
          select: {
            id: true,
            title: true,
            mimeType: true,
            status: true,
            chunkCount: true,
            sizeBytes: true,
            createdAt: true,
          },
        },
        storageFiles: {
          where: { isTrashed: false },
          orderBy: { updatedAt: "desc" },
          take: 25,
          select: {
            id: true,
            name: true,
            mimeType: true,
            category: true,
            sizeBytes: true,
            createdAt: true,
          },
        },
        workflows: {
          orderBy: { updatedAt: "desc" },
          take: 25,
          select: {
            id: true,
            name: true,
            status: true,
            version: true,
            updatedAt: true,
          },
        },
        executions: {
          orderBy: { startedAt: "desc" },
          take: 25,
          select: {
            id: true,
            workflowId: true,
            status: true,
            triggerType: true,
            completedNodes: true,
            totalNodes: true,
            durationMs: true,
            startedAt: true,
            workflow: { select: { name: true } },
          },
        },
        memories: {
          orderBy: { updatedAt: "desc" },
          take: 30,
          select: {
            id: true,
            scope: true,
            key: true,
            content: true,
            importance: true,
            approved: true,
            updatedAt: true,
          },
        },
        reports: {
          orderBy: { updatedAt: "desc" },
          take: 25,
          select: {
            id: true,
            title: true,
            type: true,
            status: true,
            summary: true,
            version: true,
            awseExecutionId: true,
            updatedAt: true,
            author: { select: { name: true, email: true } },
          },
        },
        activities: {
          orderBy: { createdAt: "desc" },
          take: 40,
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

    if (!project) {
      return NextResponse.json({ success: false, error: "Project not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        ...project,
        myRole: access.role,
        storageFiles: project.storageFiles.map((f) => ({
          ...f,
          sizeBytes: Number(f.sizeBytes),
        })),
      },
    });
  } catch (err) {
    console.error("[projects/[id] GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load project" }, { status: 500 });
  }
}

export async function PATCH(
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
      name?: string;
      description?: string;
      desc?: string;
      status?: string;
      progress?: number;
      tags?: string[];
      dueDate?: string | null;
      settings?: Record<string, unknown>;
      addMemberEmail?: string;
      memberRole?: "OWNER" | "EDITOR" | "VIEWER";
    };

    if (body.addMemberEmail) {
      if (access.role !== "OWNER") {
        return NextResponse.json(
          { success: false, error: "Only project owners can manage members" },
          { status: 403 },
        );
      }
      const email = body.addMemberEmail.trim().toLowerCase();
      const targetUser = await prisma.user.findFirst({
        where: { email, organizationId: auth.user.orgId },
        select: { id: true, name: true, email: true },
      });
      if (!targetUser) {
        return NextResponse.json({ success: false, error: "Organization member not found" }, { status: 404 });
      }
      const nextRole = body.memberRole ?? "EDITOR";
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: id, userId: targetUser.id } },
        create: { projectId: id, userId: targetUser.id, role: nextRole },
        update: { role: nextRole },
      });
      await recordProjectActivity({
        projectId: id,
        organizationId: auth.user.orgId,
        actorId: auth.user.sub,
        actorName: auth.user.name || auth.user.email,
        action: "member.added",
        targetType: "member",
        targetId: targetUser.id,
        summary: `Added ${targetUser.name || targetUser.email} to project as ${nextRole}.`,
      });
    }

    const parsedDue =
      body.dueDate === null
        ? null
        : body.dueDate
          ? new Date(body.dueDate)
          : undefined;

    const updated = await prisma.project.update({
      where: { id },
      data: {
        ...(body.name?.trim() ? { name: body.name.trim() } : {}),
        ...(body.description !== undefined || body.desc !== undefined
          ? { description: String(body.description ?? body.desc ?? "").trim() }
          : {}),
        ...(body.status ? { status: body.status.trim() } : {}),
        ...(typeof body.progress === "number"
          ? { progress: Math.max(0, Math.min(100, Math.round(body.progress))) }
          : {}),
        ...(Array.isArray(body.tags)
          ? { tags: body.tags.map((t) => String(t).trim()).filter(Boolean) }
          : {}),
        ...(parsedDue !== undefined
          ? { dueDate: parsedDue && !Number.isNaN(parsedDue.getTime()) ? parsedDue : null }
          : {}),
        ...(body.settings !== undefined ? { settings: body.settings as never } : {}),
      },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
        _count: { select: { memories: true, members: true, tasks: true, reports: true } },
      },
    });

    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "project.updated",
      targetType: "project",
      targetId: id,
      summary: `Updated workspace "${updated.name}" (${updated.status}, ${updated.progress}%).`,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[projects/[id] PATCH]", err);
    return NextResponse.json({ success: false, error: "Failed to update project" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireProjectAccess(id, auth.user, "OWNER");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    await prisma.project.delete({ where: { id } });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[projects/[id] DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete project" }, { status: 500 });
  }
}
