import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, getCurrentUser, hashToken } from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import {
  EmailDeliveryError,
  EmailNotConfiguredError,
  isEmailConfigured,
  sendMail,
} from "@/lib/mailer";

async function verifyEmailToken(rawToken: string, req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  const tokenHash = hashToken(rawToken);
  const record = await prisma.verificationToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !record ||
    record.type !== "EMAIL_VERIFY" ||
    record.usedAt !== null ||
    record.expiresAt <= new Date() ||
    !record.user
  ) {
    return NextResponse.json(
      { success: false, error: "Invalid or expired email verification token." },
      { status: 400 },
    );
  }

  await prisma.$transaction([
    prisma.user.update({
      where: { id: record.user.id },
      data: { emailVerifiedAt: new Date() },
    }),
    prisma.verificationToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
  ]);

  await logSecurityEvent({
    userId: record.user.id,
    organizationId: record.user.organizationId,
    email: record.user.email,
    event: "EMAIL_VERIFIED",
    ipAddress,
    userAgent,
  });

  return NextResponse.json({
    success: true,
    message: "Email verified successfully.",
    email: record.user.email,
  });
}

export async function GET(req: NextRequest) {
  try {
    const token = req.nextUrl.searchParams.get("token")?.trim() ?? "";
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Verification token is required." },
        { status: 400 },
      );
    }
    return verifyEmailToken(token, req);
  } catch (err) {
    console.error("[verify-email GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      token?: string;
      action?: string;
    } | null;

    if (body?.action === "resend") {
      const currentUser = await getCurrentUser(req);
      if (!currentUser) {
        return NextResponse.json({ success: false, error: "Authentication required." }, { status: 401 });
      }

      if (!isEmailConfigured()) {
        return NextResponse.json(
          { success: false, error: "Email delivery is not configured." },
          { status: 503 },
        );
      }

      const rate = checkRateLimit(`verify-resend:${currentUser.sub}`, 5, 15 * 60 * 1000);
      if (!rate.allowed) {
        return NextResponse.json(
          { success: false, error: `Rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.` },
          { status: 429 },
        );
      }

      const user = await prisma.user.findUnique({ where: { id: currentUser.sub } });
      if (!user) {
        return NextResponse.json({ success: false, error: "User not found." }, { status: 404 });
      }
      if (user.emailVerifiedAt) {
        return NextResponse.json({ success: true, message: "Email is already verified." });
      }

      const rawToken = generateOpaqueToken("nx_ev_", 24);
      const record = await prisma.verificationToken.create({
        data: {
          userId: user.id,
          email: user.email,
          type: "EMAIL_VERIFY",
          tokenHash: hashToken(rawToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
      const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(rawToken)}`;

      try {
        await sendMail({
          to: user.email,
          subject: "Verify your NEXUS AI email address",
          text: `Verify your NEXUS AI email by opening: ${verifyUrl}\n\nThis link expires in 24 hours.`,
        });
      } catch (mailErr) {
        await prisma.verificationToken.delete({ where: { id: record.id } }).catch(() => {});
        const status = mailErr instanceof EmailNotConfiguredError ? 503 : 502;
        const msg =
          mailErr instanceof EmailDeliveryError || mailErr instanceof EmailNotConfiguredError
            ? mailErr.message
            : "Failed to deliver verification email.";
        return NextResponse.json({ success: false, error: msg }, { status });
      }

      return NextResponse.json({ success: true, message: "Verification email sent." });
    }

    const token = body?.token?.trim() ?? "";
    if (!token) {
      return NextResponse.json(
        { success: false, error: "Verification token is required." },
        { status: 400 },
      );
    }

    return verifyEmailToken(token, req);
  } catch (err) {
    console.error("[verify-email POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
