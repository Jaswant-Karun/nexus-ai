import { NextRequest, NextResponse } from "next/server";
import {
  clearAuthCookie,
  getCurrentUser,
  getRefreshToken,
  revokeAllUserSessions,
  revokeSessionByRefreshToken,
} from "@/lib/auth";
import { getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as {
      refreshToken?: string;
      allSessions?: boolean;
    } | null;

    const currentUser = await getCurrentUser(req);
    const refresh = body?.refreshToken?.trim() || (await getRefreshToken());

    if (body?.allSessions && currentUser) {
      await revokeAllUserSessions(currentUser.sub);
    } else if (refresh) {
      await revokeSessionByRefreshToken(refresh);
    }

    await clearAuthCookie();

    if (currentUser) {
      await logSecurityEvent({
        userId: currentUser.sub,
        organizationId: currentUser.orgId,
        email: currentUser.email,
        event: body?.allSessions ? "LOGOUT_ALL" : "LOGOUT",
        ipAddress,
        userAgent,
      });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[logout]", err);
    await clearAuthCookie();
    return NextResponse.json({ success: true });
  }
}
