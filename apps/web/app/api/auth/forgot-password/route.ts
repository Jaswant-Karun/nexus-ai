import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashToken } from "@/lib/auth";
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
            "Email delivery is not configured. Configure RESEND_API_KEY or SMTP_HOST, SMTP_USER, SMTP_PASS, and MAIL_FROM.",
        },
        { status: 503 },
      );
    }

    const body = (await req.json().catch(() => null)) as { email?: string } | null;
    const email = body?.email?.trim().toLowerCase() ?? "";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { success: false, error: "A valid email address is required." },
        { status: 400 },
      );
    }

    const rate = checkRateLimit(`forgot-pw:${ipAddress}:${email}`, 5, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many password reset requests. Retry in ${rate.retryAfterSeconds}s.`,
        },
        { status: 429 },
      );
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, organizationId: true },
    });

    if (user) {
      // Invalidate previous unused reset tokens for this user
      await prisma.verificationToken.updateMany({
        where: { userId: user.id, type: "PASSWORD_RESET", usedAt: null },
        data: { usedAt: new Date() },
      });

      const rawToken = generateOpaqueToken("nx_pr_", 32);
      const record = await prisma.verificationToken.create({
        data: {
          userId: user.id,
          email: user.email,
          type: "PASSWORD_RESET",
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
      const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

      try {
        await sendMail({
          to: user.email,
          subject: "NEXUS AI — Reset Your Password",
          text: `A password reset was requested for your NEXUS AI account.\n\nReset your password here: ${resetUrl}\n\nThis link expires in 15 minutes and can only be used once.`,
        });
      } catch (mailErr) {
        await prisma.verificationToken.delete({ where: { id: record.id } }).catch(() => {});
        const status = mailErr instanceof EmailNotConfiguredError ? 503 : 502;
        const msg =
          mailErr instanceof EmailDeliveryError || mailErr instanceof EmailNotConfiguredError
            ? mailErr.message
            : "Failed to send password reset email.";
        return NextResponse.json({ success: false, error: msg }, { status });
      }

      await logSecurityEvent({
        userId: user.id,
        organizationId: user.organizationId,
        email: user.email,
        event: "PASSWORD_RESET_REQUEST",
        ipAddress,
        userAgent,
      });
    }

    return NextResponse.json({
      success: true,
      message: "If an account exists for that email, a password reset link has been sent.",
    });
  } catch (err) {
    console.error("[forgot-password]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
