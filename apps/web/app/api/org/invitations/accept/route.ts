import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createSession,
  hashPassword,
  hashToken,
  setAuthCookies,
} from "@/lib/auth";
import { getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";

export async function POST(req: NextRequest) {
  const { ipAddress, userAgent } = getClientContext(req);
  try {
    const body = (await req.json().catch(() => null)) as {
      token?: string;
      name?: string;
      password?: string;
    } | null;

    const rawToken = body?.token?.trim() ?? "";
    if (!rawToken) {
      return NextResponse.json(
        { success: false, error: "Invitation token is required." },
        { status: 400 },
      );
    }

    const invite = await prisma.organizationInvitation.findUnique({
      where: { tokenHash: hashToken(rawToken) },
      include: { organization: true },
    });

    if (
      !invite ||
      invite.revokedAt ||
      invite.acceptedAt ||
      invite.expiresAt <= new Date()
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid, expired, or already used invitation." },
        { status: 400 },
      );
    }

    let user = await prisma.user.findUnique({ where: { email: invite.email } });

    if (!user) {
      const name = body?.name?.trim() || invite.email.split("@")[0];
      const password = body?.password ?? "";
      if (password.length < 8) {
        return NextResponse.json(
          {
            success: false,
            needsRegistration: true,
            email: invite.email,
            error: "Please set a password (minimum 8 characters) to activate your invited account.",
          },
          { status: 400 },
        );
      }

      const passwordHash = await hashPassword(password);
      user = await prisma.user.create({
        data: {
          email: invite.email,
          name,
          passwordHash,
          role: invite.role,
          emailVerifiedAt: new Date(),
          organizationId: invite.organizationId,
        },
      });
    } else {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          organizationId: invite.organizationId,
          role: invite.role,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
        },
      });
    }

    await prisma.organizationInvitation.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    });

    const session = await createSession(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        organizationId: invite.organizationId,
      },
      req,
    );
    await setAuthCookies(session.accessToken, session.refreshToken);

    await logSecurityEvent({
      userId: user.id,
      organizationId: invite.organizationId,
      email: user.email,
      event: "INVITE_ACCEPTED",
      ipAddress,
      userAgent,
      metadata: { invitationId: invite.id, role: invite.role },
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
        orgId: invite.organizationId,
        orgName: invite.organization.name,
      },
    });
  } catch (err) {
    console.error("[org/invitations/accept POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
