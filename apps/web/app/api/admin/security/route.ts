import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";
import { sanitizeForAdminOutput } from "@/lib/admin-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const orgId = auth.user.orgId;
  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);

  const [
    totalUsers,
    twoFaUsers,
    verifiedUsers,
    lockedUsers,
    activeSessions,
    activeTokens,
    securityEvents,
    failedLoginCount7d,
  ] = await Promise.all([
    prisma.user.count({ where: { organizationId: orgId } }),
    prisma.user.count({ where: { organizationId: orgId, twoFactorEnabled: true } }),
    prisma.user.count({ where: { organizationId: orgId, emailVerifiedAt: { not: null } } }),
    prisma.user.findMany({
      where: { organizationId: orgId, lockedUntil: { gt: now } },
      select: { id: true, name: true, email: true, failedLoginCount: true, lockedUntil: true },
    }),
    prisma.userSession.findMany({
      where: { user: { organizationId: orgId }, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { lastRefreshedAt: "desc" },
      take: 30,
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        lastRefreshedAt: true,
        expiresAt: true,
        user: { select: { id: true, name: true, email: true, role: true } },
      },
    }),
    prisma.apiToken.findMany({
      where: { organizationId: orgId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        lastUsedAt: true,
        expiresAt: true,
        createdAt: true,
        user: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.securityAuditLog.findMany({
      where: {
        OR: [{ organizationId: orgId }, { organizationId: null }],
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        event: true,
        email: true,
        ipAddress: true,
        metadata: true,
        createdAt: true,
      },
    }),
    prisma.securityAuditLog.count({
      where: {
        OR: [{ organizationId: orgId }, { organizationId: null }],
        event: { contains: "failed" },
        createdAt: { gte: sevenDaysAgo },
      },
    }),
  ]);

  const twoFactorAdoptionPct =
    totalUsers > 0 ? Number(((twoFaUsers / totalUsers) * 100).toFixed(1)) : null;

  return NextResponse.json(
    {
      success: true,
      data: {
        posture: {
          totalUsers,
          twoFaUsers,
          twoFactorAdoptionPct,
          verifiedUsers,
          lockedAccountsCount: lockedUsers.length,
          activeSessionsCount: activeSessions.length,
          activeApiTokensCount: activeTokens.length,
          failedLogins7d: failedLoginCount7d,
        },
        lockedUsers,
        activeSessions,
        activeTokens,
        securityEvents: securityEvents.map((e) => ({
          ...e,
          metadata: sanitizeForAdminOutput(e.metadata),
        })),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    action?: "revoke_session" | "revoke_token" | "unlock_user";
    id?: string;
  } | null;

  const id = body?.id?.trim();
  if (!body?.action || !id) {
    return NextResponse.json({ success: false, error: "action and id are required" }, { status: 400 });
  }

  if (body.action === "revoke_session") {
    const res = await prisma.userSession.updateMany({
      where: { id, user: { organizationId: auth.user.orgId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) {
      return NextResponse.json({ success: false, error: "Active session not found" }, { status: 404 });
    }
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.session_revoked",
      ipAddress,
      userAgent,
      metadata: { sessionId: id },
    });
    return NextResponse.json({ success: true });
  }

  if (body.action === "revoke_token") {
    const res = await prisma.apiToken.updateMany({
      where: { id, organizationId: auth.user.orgId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (res.count === 0) {
      return NextResponse.json({ success: false, error: "Active API token not found" }, { status: 404 });
    }
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.api_token_revoked",
      ipAddress,
      userAgent,
      metadata: { tokenId: id },
    });
    return NextResponse.json({ success: true });
  }

  if (body.action === "unlock_user") {
    const res = await prisma.user.updateMany({
      where: { id, organizationId: auth.user.orgId },
      data: { lockedUntil: null, failedLoginCount: 0 },
    });
    if (res.count === 0) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.user_unlocked",
      ipAddress,
      userAgent,
      metadata: { targetUserId: id },
    });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ success: false, error: "Unsupported action" }, { status: 400 });
}
