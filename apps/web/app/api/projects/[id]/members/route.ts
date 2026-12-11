export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { recordProjectActivity, requireProjectAccess } from "@/lib/project-report-service";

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

  const members = await prisma.projectMember.findMany({
    where: { projectId: id },
    include: { user: { select: { id: true, name: true, email: true, role: true } } },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json({ success: true, data: members });
}

export async function POST(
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

    const body = (await req.json()) as { email?: string; role?: string };
    const email = body.email?.trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ success: false, error: "Member email is required" }, { status: 400 });
    }

    const target = await prisma.user.findFirst({
      where: { email, organizationId: auth.user.orgId },
      select: { id: true, name: true, email: true },
    });
    if (!target) {
      return NextResponse.json(
        { success: false, error: "User not found inside your organization" },
        { status: 404 },
      );
    }

    const role = ["OWNER", "EDITOR", "VIEWER"].includes((body.role ?? "").toUpperCase())
      ? (body.role ?? "EDITOR").toUpperCase()
      : "EDITOR";

    const member = await prisma.projectMember.upsert({
      where: { projectId_userId: { projectId: id, userId: target.id } },
      create: { projectId: id, userId: target.id, role },
      update: { role },
      include: { user: { select: { id: true, name: true, email: true, role: true } } },
    });

    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "member.added",
      targetType: "member",
      targetId: target.id,
      summary: `Assigned ${target.name || target.email} to project as ${role}.`,
    });

    return NextResponse.json({ success: true, data: member }, { status: 201 });
  } catch (err) {
    console.error("[projects/[id]/members POST]", err);
    return NextResponse.json({ success: false, error: "Failed to add member" }, { status: 500 });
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

    const userId = req.nextUrl.searchParams.get("userId")?.trim();
    if (!userId) {
      return NextResponse.json({ success: false, error: "userId query param is required" }, { status: 400 });
    }
    if (userId === access.project.ownerId) {
      return NextResponse.json(
        { success: false, error: "Cannot remove the primary project owner" },
        { status: 400 },
      );
    }

    await prisma.projectMember.deleteMany({
      where: { projectId: id, userId },
    });

    await recordProjectActivity({
      projectId: id,
      organizationId: auth.user.orgId,
      actorId: auth.user.sub,
      actorName: auth.user.name || auth.user.email,
      action: "member.removed",
      targetType: "member",
      targetId: userId,
      summary: `Removed project member (${userId}).`,
    });

    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[projects/[id]/members DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to remove member" }, { status: 500 });
  }
}
