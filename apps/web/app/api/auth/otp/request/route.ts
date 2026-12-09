import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  generateNumericOtp,
  getCurrentUser,
  hashToken,
  verifyChallengeToken,
} from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import {
  EmailDeliveryError,
  EmailNotConfiguredError,
  isEmailConfigured,
  sendMail,
} from "@/lib/mailer";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    if (!isEmailConfigured()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Email delivery is not configured for OTP delivery. Configure RESEND_API_KEY or SMTP settings.",
        },
        { status: 503 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      challengeToken?: string;
    } | null;

    let targetUserId: string | null = null;
    let targetEmail: string | null = null;

    if (body?.challengeToken) {
      const challenge = await verifyChallengeToken(body.challengeToken);
      if (!challenge) {
        return NextResponse.json(
          { success: false, error: "Invalid or expired 2FA challenge token." },
          { status: 401 },
        );
      }
      targetUserId = challenge.sub;
      targetEmail = challenge.email;
    } else {
      const currentUser = await getCurrentUser(req);
      if (!currentUser) {
        return NextResponse.json(
          { success: false, error: "Authentication or challenge token is required." },
          { status: 401 },
        );
      }
      targetUserId = currentUser.sub;
      targetEmail = currentUser.email;
    }

    const rate = checkRateLimit(`otp-req:${targetUserId}:${ipAddress}`, 5, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many OTP requests. Retry in ${rate.retryAfterSeconds} seconds.`,
        },
        { status: 429 },
      );
    }

    const user = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found." }, { status: 404 });
    }

    // Invalidate prior unused OTP tokens for this user
    await prisma.verificationToken.updateMany({
      where: { userId: user.id, type: "OTP_2FA", usedAt: null },
      data: { usedAt: new Date() },
    });

    const otp = generateNumericOtp(6);
    const record = await prisma.verificationToken.create({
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
        subject: "NEXUS AI — Your 6-Digit Security Code",
        text: `Your NEXUS AI verification code is: ${otp}\n\nThis code expires in 10 minutes.`,
      });
    } catch (mailErr) {
      await prisma.verificationToken.delete({ where: { id: record.id } }).catch(() => {});
      const status = mailErr instanceof EmailNotConfiguredError ? 503 : 502;
      const msg =
        mailErr instanceof EmailDeliveryError || mailErr instanceof EmailNotConfiguredError
          ? mailErr.message
          : "Failed to send OTP code.";
      return NextResponse.json({ success: false, error: msg }, { status });
    }

    await logSecurityEvent({
      userId: user.id,
      organizationId: user.organizationId,
      email: user.email,
      event: "OTP_REQUESTED",
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      email: targetEmail,
      expiresInSeconds: 600,
      message: "Verification code sent to your email.",
    });
  } catch (err) {
    console.error("[otp/request]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
