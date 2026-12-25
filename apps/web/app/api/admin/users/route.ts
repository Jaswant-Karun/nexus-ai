import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth, normalizeRole } from "@/lib/rbac";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_ASSIGNABLE_ROLES = new Set(["ADMIN", "MEMBER", "GUEST"]);

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const search = (req.nextUrl.searchParams.get("search") ?? "").trim();
    const roleFilter = (req.nextUrl.searchParams.get("role") ?? "").trim().toUpperCase();
    const verifiedParam = req.nextUrl.searchParams.get("verified");

    const where: Record<string, unknown> = {
      organizationId: user.orgId,
    };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }
    if (roleFilter && ["ADMIN", "MEMBER", "GUEST", "SYSTEM"].includes(roleFilter)) {
      where.role = roleFilter;
    }
    if (verifiedParam === "true") {
      where.emailVerifiedAt = { not: null };
    } else if (verifiedParam === "false") {
      where.emailVerifiedAt = null;
    }

    const [users, invitations] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          emailVerifiedAt: true,
          twoFactorEnabled: true,
          failedLoginCount: true,
          lockedUntil: true,
          lastLoginAt: true,
          createdAt: true,
          organization: { select: { id: true, name: true, plan: true } },
          _count: {
            select: {
              sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } },
              apiTokens: { where: { revokedAt: null } },
            },
          },
        },
      }),
      prisma.organizationInvitation.findMany({
        where: { organizationId: user.orgId, acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          email: true,
          role: true,
          department: true,
          expiresAt: true,
          createdAt: true,
        },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        data: users,
        invitations,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[admin/users GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    userId?: string;
    role?: string;
    locked?: boolean;
    revokeSessions?: boolean;
  } | null;

  const targetId = body?.userId?.trim();
  if (!targetId) {
    return NextResponse.json({ success: false, error: "userId is required" }, { status: 400 });
  }

  const target = await prisma.user.findFirst({
    where: {
      id: targetId,
      ...(auth.user.role === "SYSTEM" ? {} : { organizationId: auth.user.orgId }),
    },
    select: {
      id: true,
      email: true,
      role: true,
      organizationId: true,
      lockedUntil: true,
    },
  });

  if (!target) {
    return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
  }

  if (target.role === "SYSTEM" && auth.user.role !== "SYSTEM") {
    return NextResponse.json(
      { success: false, error: "SYSTEM identities cannot be modified by organization admins." },
      { status: 403 },
    );
  }

  const updates: Record<string, unknown> = {};
  const auditDetails: Record<string, unknown> = { targetUserId: target.id, targetEmail: target.email };

  if (body?.role !== undefined) {
    const nextRole = normalizeRole(body.role);
    if (!ALLOWED_ASSIGNABLE_ROLES.has(nextRole)) {
      return NextResponse.json(
        { success: false, error: "Role must be ADMIN, MEMBER, or GUEST." },
        { status: 400 },
      );
    }
    if (target.id === auth.user.sub && nextRole !== "ADMIN") {
      return NextResponse.json(
        { success: false, error: "You cannot demote your own active administrator account." },
        { status: 400 },
      );
    }
    updates.role = nextRole;
    auditDetails.previousRole = target.role;
    auditDetails.newRole = nextRole;
  }

  if (typeof body?.locked === "boolean") {
    if (target.id === auth.user.sub && body.locked) {
      return NextResponse.json(
        { success: false, error: "You cannot lock your own account." },
        { status: 400 },
      );
    }
    updates.lockedUntil = body.locked ? new Date(Date.now() + 365 * 86_400_000) : null;
    updates.failedLoginCount = 0;
    auditDetails.locked = body.locked;
  }

  let updatedUser = null;
  if (Object.keys(updates).length > 0) {
    updatedUser = await prisma.user.update({
      where: { id: target.id },
      data: updates,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        lockedUntil: true,
      },
    });
  }

  let revokedSessionCount = 0;
  if (body?.revokeSessions) {
    const res = await prisma.userSession.updateMany({
      where: { userId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    revokedSessionCount = res.count;
    auditDetails.revokedSessionCount = revokedSessionCount;
  }

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: target.organizationId,
    email: auth.user.email,
    event: "admin.user_updated",
    ipAddress,
    userAgent,
    metadata: auditDetails,
  });

  return NextResponse.json({
    success: true,
    data: updatedUser,
    revokedSessionCount,
  });
}
