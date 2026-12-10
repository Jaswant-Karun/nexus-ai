import { NextRequest, NextResponse } from "next/server";
import {
  clearAuthCookie,
  getRefreshToken,
  rotateRefreshSession,
  setAuthCookies,
} from "@/lib/auth";
import { getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as { refreshToken?: string } | null;
    const rawRefresh = body?.refreshToken?.trim() || (await getRefreshToken());

    if (!rawRefresh) {
      return NextResponse.json(
        { success: false, error: "Refresh token is required." },
        { status: 401 },
      );
    }

    const rotated = await rotateRefreshSession(rawRefresh, req);
    if (!rotated) {
      await clearAuthCookie();
      return NextResponse.json(
        { success: false, error: "Invalid or expired refresh token." },
        { status: 401 },
      );
    }

    await setAuthCookies(rotated.accessToken, rotated.refreshToken, req);

    await logSecurityEvent({
      userId: rotated.user.id,
      organizationId: rotated.user.organizationId,
      email: rotated.user.email,
      event: "SESSION_REFRESH",
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      token: rotated.accessToken,
      accessToken: rotated.accessToken,
      refreshToken: rotated.refreshToken,
      expiresIn: rotated.expiresIn,
      user: {
        id: rotated.user.id,
        name: rotated.user.name,
        email: rotated.user.email,
        role: rotated.user.role,
        orgId: rotated.user.organizationId,
        orgName: rotated.user.organizationName,
        orgPlan: rotated.user.organizationPlan,
      },
    });
  } catch (err) {
    console.error("[refresh]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
