import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOpaqueToken, hashToken } from "@/lib/auth";
import { requireAuth, normalizeRole } from "@/lib/rbac";
import { getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import {
  EmailDeliveryError,
  EmailNotConfiguredError,
  isEmailConfigured,
  sendMail,
} from "@/lib/mailer";

const INVITABLE_ROLES = new Set(["ADMIN", "MEMBER", "GUEST"]);

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const invitations = await prisma.organizationInvitation.findMany({
    where: { organizationId: auth.user.orgId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      role: true,
      department: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
      createdAt: true,
      invitedBy: { select: { name: true, email: true } },
    },
  });

  return NextResponse.json({ success: true, invitations });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const { ipAddress, userAgent } = getClientContext(req);
  try {
    if (!isEmailConfigured()) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Email delivery is not configured. Configure RESEND_API_KEY or SMTP settings to send invitations.",
        },
        { status: 503 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      emails?: string[] | string;
      role?: string;
      department?: string;
    } | null;

    const rawList = Array.isArray(body?.emails)
      ? body.emails
      : typeof body?.emails === "string"
        ? body.emails.split(/[\s,;]+/)
        : [];

    const emails = Array.from(
      new Set(
        rawList
          .map((e) => e.trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)),
      ),
    );

    if (emails.length === 0 || emails.length > 20) {
      return NextResponse.json(
        { success: false, error: "Provide between 1 and 20 valid email addresses." },
        { status: 400 },
      );
    }

    const requestedRole = normalizeRole(body?.role || "MEMBER");
    const role = INVITABLE_ROLES.has(requestedRole) ? requestedRole : "MEMBER";
    const department = body?.department?.trim() || null;

    const org = await prisma.organization.findUnique({ where: { id: auth.user.orgId } });
    if (!org) {
      return NextResponse.json({ success: false, error: "Organization not found." }, { status: 404 });
    }

    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
    const createdIds: string[] = [];

    for (const email of emails) {
      const rawToken = generateOpaqueToken("nx_inv_", 24);
      const invite = await prisma.organizationInvitation.create({
        data: {
          organizationId: org.id,
          email,
          role: role as "ADMIN" | "MEMBER" | "GUEST",
          department,
          tokenHash: hashToken(rawToken),
          invitedById: auth.user.sub,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      const acceptUrl = `${appUrl}/accept-invite?token=${encodeURIComponent(rawToken)}&org=${encodeURIComponent(org.name)}&email=${encodeURIComponent(email)}`;
      try {
        await sendMail({
          to: email,
          subject: `Invitation to join ${org.name} on NEXUS AI`,
          text: `${auth.user.name} invited you to join ${org.name} (${role}).\n\nAccept your invitation: ${acceptUrl}\n\nThis invitation expires in 7 days.`,
        });
        createdIds.push(invite.id);
      } catch (mailErr) {
        await prisma.organizationInvitation.delete({ where: { id: invite.id } }).catch(() => {});
        const status = mailErr instanceof EmailNotConfiguredError ? 503 : 502;
        const msg =
          mailErr instanceof EmailDeliveryError || mailErr instanceof EmailNotConfiguredError
            ? mailErr.message
            : `Failed to deliver invitation to ${email}.`;
        return NextResponse.json({ success: false, error: msg, sentCount: createdIds.length }, { status });
      }
    }

    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: org.id,
      email: auth.user.email,
      event: "INVITE_CREATED",
      ipAddress,
      userAgent,
      metadata: { count: createdIds.length, role },
    });

    return NextResponse.json(
      { success: true, sentCount: createdIds.length, invitationIds: createdIds },
      { status: 201 },
    );
  } catch (err) {
    console.error("[org/invitations POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "Invitation ID is required." }, { status: 400 });
  }

  const updated = await prisma.organizationInvitation.updateMany({
    where: { id, organizationId: auth.user.orgId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  if (updated.count === 0) {
    return NextResponse.json({ success: false, error: "Invitation not found." }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
