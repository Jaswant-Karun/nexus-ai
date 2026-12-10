import { NextRequest, NextResponse } from "next/server";
import {
  getCurrentUser,
  getRefreshToken,
  rotateRefreshSession,
  setAuthCookies,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  try {
    let jwtUser = await getCurrentUser(req);

    // If access cookie expired in browser, attempt silent rotation via HTTP-only refresh cookie
    if (!jwtUser) {
      const refresh = await getRefreshToken();
      if (refresh) {
        const rotated = await rotateRefreshSession(refresh, req);
        if (rotated) {
          await setAuthCookies(rotated.accessToken, rotated.refreshToken, req);
          jwtUser = {
            sub: rotated.user.id,
            email: rotated.user.email,
            name: rotated.user.name,
            role: rotated.user.role,
            orgId: rotated.user.organizationId,
          };
        }
      }
    }

    if (!jwtUser) {
      return NextResponse.json(
        { success: false, error: "Not authenticated" },
        { status: 401 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: jwtUser.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatarUrl: true,
        emailVerifiedAt: true,
        twoFactorEnabled: true,
        lastLoginAt: true,
        createdAt: true,
        organization: {
          select: { id: true, name: true, plan: true, slug: true },
        },
        _count: {
          select: {
            sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } },
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "User not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, user });
  } catch (err) {
    console.error("[me]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
