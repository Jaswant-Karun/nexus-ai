import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { DEFAULT_BILLING_PLANS, getOrSeedPlatformSetting, type BillingPlanSpec } from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ALLOWED_PLANS = new Set(["FREE", "PRO", "ENTERPRISE"]);

function toSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "nexus-org"
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const isClusterView =
    auth.user.role === "SYSTEM" || req.nextUrl.searchParams.get("scope") === "cluster";

  const [orgs, billingPlans] = await Promise.all([
    prisma.organization.findMany({
      where: isClusterView ? {} : { id: auth.user.orgId },
      orderBy: { createdAt: "asc" },
      include: {
        _count: {
          select: {
            users: true,
            projects: true,
            agents: true,
            workflows: true,
            storageFiles: { where: { isTrashed: false } },
          },
        },
      },
    }),
    getOrSeedPlatformSetting<BillingPlanSpec[]>(
      "billing_plans",
      "billing",
      DEFAULT_BILLING_PLANS,
    ),
  ]);

  return NextResponse.json(
    {
      success: true,
      data: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        plan: o.plan,
        createdAt: o.createdAt,
        counts: o._count,
      })),
      plans: billingPlans,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    name?: string;
    plan?: string;
  } | null;

  const name = body?.name?.trim() ?? "";
  if (name.length < 2 || name.length > 80) {
    return NextResponse.json(
      { success: false, error: "Organization name must be between 2 and 80 characters." },
      { status: 400 },
    );
  }
  const plan = (body?.plan ?? "FREE").trim().toUpperCase();
  if (!ALLOWED_PLANS.has(plan)) {
    return NextResponse.json({ success: false, error: "Plan must be FREE, PRO, or ENTERPRISE." }, { status: 400 });
  }

  const slug = `${toSlug(name)}-${Date.now().toString(36)}`;
  const created = await prisma.organization.create({
    data: { name, slug, plan },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: auth.user.orgId,
    email: auth.user.email,
    event: "admin.organization_created",
    ipAddress,
    userAgent,
    metadata: { createdOrgId: created.id, name, plan },
  });

  return NextResponse.json({ success: true, data: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    organizationId?: string;
    name?: string;
    plan?: string;
  } | null;

  const targetOrgId = (body?.organizationId ?? auth.user.orgId).trim();
  if (auth.user.role !== "SYSTEM" && targetOrgId !== auth.user.orgId) {
    return NextResponse.json(
      { success: false, error: "Forbidden: cannot modify another organization." },
      { status: 403 },
    );
  }

  const updates: Record<string, unknown> = {};
  if (typeof body?.name === "string" && body.name.trim()) {
    updates.name = body.name.trim().slice(0, 80);
  }
  if (typeof body?.plan === "string" && body.plan.trim()) {
    const nextPlan = body.plan.trim().toUpperCase();
    if (!ALLOWED_PLANS.has(nextPlan)) {
      return NextResponse.json(
        { success: false, error: "Plan must be FREE, PRO, or ENTERPRISE." },
        { status: 400 },
      );
    }
    updates.plan = nextPlan;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ success: false, error: "No valid fields provided." }, { status: 400 });
  }

  const updated = await prisma.organization.update({
    where: { id: targetOrgId },
    data: updates,
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: targetOrgId,
    email: auth.user.email,
    event: "admin.organization_updated",
    ipAddress,
    userAgent,
    metadata: updates,
  });

  return NextResponse.json({ success: true, data: updated });
}
