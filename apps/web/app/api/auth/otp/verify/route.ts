import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  getCurrentUser,
  hashToken,
  setAuthCookies,
  verifyChallengeToken,
} from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as {
      code?: string;
      challengeToken?: string;
      enableTwoFactor?: boolean;
    } | null;

    const code = (body?.code ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json(
        { success: false, error: "A valid 6-digit numeric OTP code is required." },
        { status: 400 },
      );
    }

    let userId: string;
    let isLoginChallenge = false;

    if (body?.challengeToken) {
      const challenge = await verifyChallengeToken(body.challengeToken);
      if (!challenge) {
        return NextResponse.json(
          { success: false, error: "Invalid or expired 2FA challenge token." },
          { status: 401 },
        );
      }
      userId = challenge.sub;
      isLoginChallenge = true;
    } else {
      const currentUser = await getCurrentUser(req);
      if (!currentUser) {
        return NextResponse.json(
          { success: false, error: "Authentication or challenge token is required." },
          { status: 401 },
        );
      }
      userId = currentUser.sub;
    }

    const rate = checkRateLimit(`otp-verify:${userId}:${ipAddress}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many OTP attempts. Retry in ${rate.retryAfterSeconds}s.` },
        { status: 429 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { organization: true },
    });
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found." }, { status: 404 });
    }

    const activeOtp = await prisma.verificationToken.findFirst({
      where: {
        userId: user.id,
        type: "OTP_2FA",
        usedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    if (!activeOtp) {
      return NextResponse.json(
        { success: false, error: "No active OTP code found or code has expired." },
        { status: 400 },
      );
    }

    if (activeOtp.attempts >= activeOtp.maxAttempts) {
      await prisma.verificationToken.update({
        where: { id: activeOtp.id },
        data: { usedAt: new Date() },
      });
      return NextResponse.json(
        { success: false, error: "Maximum OTP verification attempts exceeded. Request a new code." },
        { status: 429 },
      );
    }

    const candidateHash = hashToken(`OTP_2FA:${user.email}:${code}`);
    if (candidateHash !== activeOtp.tokenHash) {
      await prisma.verificationToken.update({
        where: { id: activeOtp.id },
        data: { attempts: { increment: 1 } },
      });
      await logSecurityEvent({
        userId: user.id,
        organizationId: user.organizationId,
        email: user.email,
        event: "OTP_FAILED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        { success: false, error: "Invalid verification code." },
        { status: 401 },
      );
    }

    await prisma.verificationToken.update({
      where: { id: activeOtp.id },
      data: { usedAt: new Date() },
    });

    if (body?.enableTwoFactor && !user.twoFactorEnabled) {
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true },
      });
    }

    await logSecurityEvent({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
      event: "OTP_VERIFIED",
      ipAddress,
      userAgent,
    });

    if (isLoginChallenge) {
      const session = await createSession(
        {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          organizationId: user.organizationId,
        },
        req,
      );
      await setAuthCookies(session.accessToken, session.refreshToken, req);

      return NextResponse.json({
        success: true,
        token: session.accessToken,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresIn: session.expiresIn,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          twoFactorEnabled: true,
          orgId: user.organizationId,
          orgName: user.organization.name,
          orgPlan: user.organization.plan,
        },
      });
    }

    return NextResponse.json({
      success: true,
      twoFactorEnabled: body?.enableTwoFactor ? true : user.twoFactorEnabled,
      message: "OTP code verified successfully.",
    });
  } catch (err) {
    console.error("[otp/verify]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
