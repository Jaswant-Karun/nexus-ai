export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { generateShareToken, requireReportAccess } from "@/lib/project-report-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const access = await requireReportAccess(id, auth.user, "OWNER");
  if (!access.ok) {
    return NextResponse.json({ success: false, error: access.error }, { status: access.status });
  }

  const shares = await prisma.reportShare.findMany({
    where: { reportId: id, revokedAt: null },
    include: { sharedWithUser: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ success: true, data: shares });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const access = await requireReportAccess(id, auth.user, "OWNER");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const body = (await req.json()) as {
      email?: string;
      accessLevel?: string;
      isPublicLink?: boolean;
      expiresInHours?: number;
    };

    const accessLevel = body.accessLevel?.toUpperCase() === "EDIT" ? "EDIT" : "VIEW";
    const isPublicLink = Boolean(body.isPublicLink);
    const email = body.email?.trim().toLowerCase() || null;

    if (!isPublicLink && !email) {
      return NextResponse.json(
        { success: false, error: "Either email or isPublicLink=true is required" },
        { status: 400 },
      );
    }

    let sharedWithUserId: string | null = null;
    if (email) {
      const targetUser = await prisma.user.findFirst({
        where: { email, organizationId: auth.user.orgId },
        select: { id: true },
      });
      sharedWithUserId = targetUser?.id ?? null;
    }

    const expiresAt =
      typeof body.expiresInHours === "number" && body.expiresInHours > 0
        ? new Date(Date.now() + body.expiresInHours * 3600_000)
        : null;

    const shareToken = isPublicLink ? generateShareToken() : null;

    const share = await prisma.reportShare.create({
      data: {
        reportId: id,
        organizationId: auth.user.orgId,
        sharedById: auth.user.sub,
        sharedWithUserId,
        sharedWithEmail: email,
        accessLevel: isPublicLink ? "VIEW" : accessLevel,
        shareToken,
        isPublicLink,
        expiresAt,
      },
      include: { sharedWithUser: { select: { id: true, name: true, email: true } } },
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          ...share,
          shareUrl: shareToken ? `/reports/shared/${shareToken}` : null,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[reports/[id]/share POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create share" }, { status: 500 });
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
    const access = await requireReportAccess(id, auth.user, "OWNER");
    if (!access.ok) {
      return NextResponse.json({ success: false, error: access.error }, { status: access.status });
    }

    const shareId = req.nextUrl.searchParams.get("shareId")?.trim();
    if (!shareId) {
      return NextResponse.json({ success: false, error: "shareId is required" }, { status: 400 });
    }

    await prisma.reportShare.updateMany({
      where: { id: shareId, reportId: id },
      data: { revokedAt: new Date() },
    });

    return NextResponse.json({ success: true, revoked: true });
  } catch (err) {
    console.error("[reports/[id]/share DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to revoke share" }, { status: 500 });
  }
}
