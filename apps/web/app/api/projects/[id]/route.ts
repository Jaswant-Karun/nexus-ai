export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const project = await prisma.project.findFirst({
      where: {
        id,
        organizationId: auth.user.orgId,
        OR: [
          { ownerId: auth.user.sub },
          { members: { some: { userId: auth.user.sub } } },
        ],
      },
      include: {
        owner: { select: { id: true, name: true, email: true } },
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        _count: { select: { memories: true, members: true } },
      },
    });

    if (!project) {
      return NextResponse.json({ success: false, error: "Project not found or access denied" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: project });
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
    const project = await prisma.project.findFirst({
      where: { id, organizationId: auth.user.orgId },
      include: { members: true },
    });

    if (!project) {
      return NextResponse.json({ success: false, error: "Project not found" }, { status: 404 });
    }

    const member = project.members.find((m) => m.userId === auth.user.sub);
    const canEdit = project.ownerId === auth.user.sub || member?.role === "OWNER" || member?.role === "EDITOR";
    if (!canEdit) {
      return NextResponse.json({ success: false, error: "Forbidden: project write access required" }, { status: 403 });
    }

    const body = (await req.json()) as {
      name?: string;
      description?: string;
      desc?: string;
      status?: string;
      progress?: number;
      addMemberEmail?: string;
      memberRole?: "OWNER" | "EDITOR" | "VIEWER";
    };

    if (body.addMemberEmail) {
      if (project.ownerId !== auth.user.sub && member?.role !== "OWNER") {
        return NextResponse.json({ success: false, error: "Only project owners can add members" }, { status: 403 });
      }
      const targetUser = await prisma.user.findFirst({
        where: { email: body.addMemberEmail.trim().toLowerCase(), organizationId: auth.user.orgId },
        select: { id: true },
      });
      if (!targetUser) {
        return NextResponse.json({ success: false, error: "Organization member not found" }, { status: 404 });
      }
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: id, userId: targetUser.id } },
        create: { projectId: id, userId: targetUser.id, role: body.memberRole ?? "EDITOR" },
        update: { role: body.memberRole ?? "EDITOR" },
      });
    }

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
      },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
        _count: { select: { memories: true, members: true } },
      },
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
    const project = await prisma.project.findFirst({
      where: { id, organizationId: auth.user.orgId },
      select: { id: true, ownerId: true },
    });

    if (!project) {
      return NextResponse.json({ success: false, error: "Project not found" }, { status: 404 });
    }
    if (project.ownerId !== auth.user.sub && auth.user.role.toUpperCase() !== "ADMIN") {
      return NextResponse.json({ success: false, error: "Only the project owner can delete it" }, { status: 403 });
    }

    await prisma.project.delete({ where: { id } });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[projects/[id] DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete project" }, { status: 500 });
  }
}
