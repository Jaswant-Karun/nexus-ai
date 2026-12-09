import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, hashToken, revokeAllUserSessions } from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const rate = checkRateLimit(`reset-pw:${ipAddress}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many reset attempts. Retry in ${rate.retryAfterSeconds}s.` },
        { status: 429 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      token?: string;
      password?: string;
    } | null;

    const rawToken = body?.token?.trim() ?? "";
    const newPassword = body?.password ?? "";

    if (!rawToken) {
      return NextResponse.json(
        { success: false, error: "Reset token is required." },
        { status: 400 },
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { success: false, error: "Password must be at least 8 characters." },
        { status: 400 },
      );
    }

    const tokenHash = hashToken(rawToken);
    const record = await prisma.verificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (
      !record ||
      record.type !== "PASSWORD_RESET" ||
      record.usedAt !== null ||
      record.expiresAt <= new Date() ||
      !record.user
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid or expired password reset token." },
        { status: 400 },
      );
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: record.user.id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      }),
      prisma.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() },
      }),
    ]);

    await revokeAllUserSessions(record.user.id);

    await logSecurityEvent({
      userId: record.user.id,
      organizationId: record.user.organizationId,
      email: record.user.email,
      event: "PASSWORD_RESET_COMPLETE",
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      message: "Password updated successfully. All active sessions have been signed out.",
    });
  } catch (err) {
    console.error("[reset-password]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
