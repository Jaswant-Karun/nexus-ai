import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  comparePassword,
  createSession,
  generateNumericOtp,
  hashToken,
  setAuthCookies,
  signChallengeToken,
} from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import { EmailDeliveryError, EmailNotConfiguredError, sendMail } from "@/lib/mailer";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as { email?: string; password?: string } | null;
    const email = body?.email?.trim() ?? "";
    const password = body?.password ?? "";

    if (!email || !password) {
      return NextResponse.json(
        { success: false, error: "Email and password are required" },
        { status: 400 },
      );
    }

    const emailLower = email.toLowerCase();
    const rate = checkRateLimit(`login:${ipAddress}:${emailLower}`, 15, 15 * 60 * 1000);
    if (!rate.allowed) {
      await logSecurityEvent({
        email: emailLower,
        event: "LOGIN_RATE_LIMITED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        {
          success: false,
          error: `Too many login attempts. Retry in ${rate.retryAfterSeconds} seconds.`,
        },
        { status: 429 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: emailLower },
      include: { organization: true },
    });

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      const minutesLeft = Math.max(1, Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000));
      await logSecurityEvent({
        userId: user.id,
        organizationId: user.organizationId,
        email: emailLower,
        event: "LOGIN_LOCKED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        {
          success: false,
          error: `Account temporarily locked due to failed attempts. Try again in ${minutesLeft} minute(s).`,
        },
        { status: 429 },
      );
    }

    const dummyHash = "$2b$12$invalidhashpadding000000000000000000000000000000000000000";
    const passwordMatch = await comparePassword(password, user?.passwordHash ?? dummyHash);

    if (!user || !user.passwordHash || !passwordMatch) {
      if (user) {
        const nextFailed = user.failedLoginCount + 1;
        const lockUntil =
          nextFailed >= MAX_FAILED_ATTEMPTS
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000)
            : null;
        await prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: nextFailed, lockedUntil: lockUntil },
        });
      }
      await logSecurityEvent({
        userId: user?.id ?? null,
        organizationId: user?.organizationId ?? null,
        email: emailLower,
        event: "LOGIN_FAILED",
        ipAddress,
        userAgent,
      });
      return NextResponse.json(
        { success: false, error: "Invalid email or password" },
        { status: 401 },
      );
    }

    // Reset failed counter on valid credentials
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    // If 2FA is enabled, require OTP verification via real email delivery
    if (user.twoFactorEnabled) {
      const otp = generateNumericOtp(6);
      const otpRecord = await prisma.verificationToken.create({
        data: {
          userId: user.id,
          email: user.email,
          type: "OTP_2FA",
          tokenHash: hashToken(`OTP_2FA:${user.email}:${otp}`),
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
          maxAttempts: 5,
        },
      });

      try {
        await sendMail({
          to: user.email,
          subject: "NEXUS AI — Your Two-Factor Verification Code",
          text: `Your NEXUS AI verification code is: ${otp}\n\nThis code expires in 10 minutes.`,
        });
      } catch (mailErr) {
        await prisma.verificationToken.delete({ where: { id: otpRecord.id } }).catch(() => {});
        const status = mailErr instanceof EmailNotConfiguredError ? 503 : 502;
        const msg =
          mailErr instanceof EmailNotConfiguredError || mailErr instanceof EmailDeliveryError
            ? mailErr.message
            : "Failed to deliver 2FA verification code.";
        return NextResponse.json({ success: false, error: msg }, { status });
      }

      const challengeToken = await signChallengeToken(user.id, user.email);
      await logSecurityEvent({
        userId: user.id,
        organizationId: user.organizationId,
        email: user.email,
        event: "OTP_CHALLENGE_ISSUED",
        ipAddress,
        userAgent,
      });

      return NextResponse.json({
        success: true,
        requires2fa: true,
        challengeToken,
        message: "A 6-digit verification code has been sent to your email.",
      });
    }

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

    await logSecurityEvent({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
      event: "LOGIN_SUCCESS",
      ipAddress,
      userAgent,
    });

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
        emailVerifiedAt: user.emailVerifiedAt,
        twoFactorEnabled: user.twoFactorEnabled,
        orgId: user.organizationId,
        orgName: user.organization.name,
        orgPlan: user.organization.plan,
      },
    });
  } catch (err) {
    console.error("[login]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
