export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";
import {
  mergeOrganizationPreferences,
  validateOrganizationSettingsPatch,
} from "@/lib/settings-service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const org = await prisma.organization.findUnique({
      where: { id: auth.user.orgId },
      select: { id: true, name: true, slug: true, plan: true, preferences: true },
    });
    if (!org) {
      return NextResponse.json({ success: false, error: "Organization not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        canEdit: auth.user.role === "ADMIN" || auth.user.role === "SYSTEM",
        preferences: mergeOrganizationPreferences(org.preferences),
      },
    });
  } catch (err) {
    console.error("[settings/organization GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = await req.json().catch(() => null);
    const existing = await prisma.organization.findUnique({
      where: { id: auth.user.orgId },
      select: { id: true, name: true, slug: true, plan: true, preferences: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Organization not found" }, { status: 404 });
    }

    const current = mergeOrganizationPreferences(existing.preferences);
    const validated = validateOrganizationSettingsPatch(body, current);
    if (!validated.ok) {
      return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
    }

    const updated = await prisma.organization.update({
      where: { id: auth.user.orgId },
      data: {
        ...(validated.name ? { name: validated.name } : {}),
        ...(validated.slug ? { slug: validated.slug } : {}),
        preferences: validated.nextPreferences as never,
      },
      select: { id: true, name: true, slug: true, plan: true, preferences: true },
    });

    const { ipAddress, userAgent } = getClientContext(req);
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "ORGANIZATION_SETTINGS_UPDATED",
      ipAddress,
      userAgent,
      metadata: {
        updatedSections: Object.keys((body ?? {}) as Record<string, unknown>),
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        plan: updated.plan,
        canEdit: true,
        preferences: mergeOrganizationPreferences(updated.preferences),
      },
    });
  } catch (err) {
    console.error("[settings/organization PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
