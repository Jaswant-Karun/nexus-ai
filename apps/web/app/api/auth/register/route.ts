import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  setAuthCookies,
} from "@/lib/auth";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import { isEmailConfigured, sendMail } from "@/lib/mailer";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const rate = checkRateLimit(`register:${ipAddress}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many registration requests. Retry in ${rate.retryAfterSeconds}s.` },
        { status: 429 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      name?: string;
      email?: string;
      password?: string;
      orgName?: string;
    } | null;

    const name = body?.name?.trim() ?? "";
    const email = body?.email?.trim() ?? "";
    const password = body?.password ?? "";
    const orgName = body?.orgName?.trim();

    if (!name || !email || !password) {
      return NextResponse.json(
        { success: false, error: "name, email and password are required" },
        { status: 400 },
      );
    }

    const emailLower = email.toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailLower)) {
      return NextResponse.json(
        { success: false, error: "Invalid email address" },
        { status: 400 },
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { success: false, error: "Password must be at least 8 characters" },
        { status: 400 },
      );
    }

    const existing = await prisma.user.findUnique({ where: { email: emailLower } });
    if (existing) {
      return NextResponse.json(
        { success: false, error: "An account with this email already exists" },
        { status: 409 },
      );
    }

    const baseSlug = (orgName || `${name}-workspace`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || "workspace";

    // Prevent silently joining another tenant's existing organization as ADMIN
    const existingOrg = await prisma.organization.findUnique({ where: { slug: baseSlug } });
    if (existingOrg && orgName) {
      return NextResponse.json(
        {
          success: false,
          error: "An organization with that name already exists. Ask an organization admin for an invitation.",
        },
        { status: 409 },
      );
    }

    const finalSlug = existingOrg ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;
    const passwordHash = await hashPassword(password);

    const { user, org } = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { name: orgName || `${name}'s Organization`, slug: finalSlug },
      });

      const user = await tx.user.create({
        data: {
          name,
          email: emailLower,
          passwordHash,
          role: "ADMIN",
          organizationId: org.id,
        },
      });

      return { user, org };
    });

    // Generate email verification token and deliver only if mail provider is configured
    let emailVerificationSent = false;
    let emailError: string | undefined;
    const rawVerifyToken = generateOpaqueToken("nx_ev_", 24);
    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        email: user.email,
        type: "EMAIL_VERIFY",
        tokenHash: hashToken(rawVerifyToken),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    if (isEmailConfigured()) {
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
      const verifyUrl = `${appUrl}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
      try {
        await sendMail({
          to: user.email,
          subject: "Verify your NEXUS AI email address",
          text: `Welcome to NEXUS AI!\n\nVerify your email by opening: ${verifyUrl}\n\nThis link expires in 24 hours.`,
        });
        emailVerificationSent = true;
      } catch (err) {
        emailError = err instanceof Error ? err.message : "Failed to send verification email";
      }
    } else {
      emailError = "Email provider not configured; verify email once SMTP/Resend is configured.";
    }

    const session = await createSession(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: org.id,
      },
      req,
    );

    await setAuthCookies(session.accessToken, session.refreshToken, req);

    await logSecurityEvent({
      userId: user.id,
      organizationId: org.id,
      email: user.email,
      event: "REGISTER",
      ipAddress,
      userAgent,
      metadata: { emailVerificationSent },
    });

    return NextResponse.json(
      {
        success: true,
        token: session.accessToken,
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresIn: session.expiresIn,
        emailVerificationSent,
        ...(emailError ? { emailWarning: emailError } : {}),
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          orgId: org.id,
          orgName: org.name,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[register]", err);
    return NextResponse.json(
      { success: false, error: "Internal server error" },
      { status: 500 },
    );
  }
}
