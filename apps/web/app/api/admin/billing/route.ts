import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  DEFAULT_BILLING_PLANS,
  getOrSeedPlatformSetting,
  type BillingPlanSpec,
} from "@/lib/admin-service";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const orgId = auth.user.orgId;
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const [org, plans, seatsUsed, storageAgg, monthlyTokensAgg, monthlyWorkflows] =
    await Promise.all([
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { id: true, name: true, slug: true, plan: true, updatedAt: true },
      }),
      getOrSeedPlatformSetting<BillingPlanSpec[]>(
        "billing_plans",
        "billing",
        DEFAULT_BILLING_PLANS,
      ),
      prisma.user.count({ where: { organizationId: orgId } }),
      prisma.storageFile.aggregate({
        where: { organizationId: orgId, isTrashed: false },
        _sum: { sizeBytes: true },
      }),
      prisma.aiUsageEvent.aggregate({
        where: { organizationId: orgId, createdAt: { gte: monthStart } },
        _sum: { totalTokens: true, costUsd: true },
      }),
      prisma.workflowExecution.count({
        where: { organizationId: orgId, startedAt: { gte: monthStart } },
      }),
    ]);

  const currentPlanId = (org?.plan ?? "FREE").toUpperCase();
  const activePlanSpec =
    plans.find((p) => p.id === currentPlanId) ?? plans[0] ?? DEFAULT_BILLING_PLANS[0];

  const storageBytesUsed = Number(storageAgg._sum.sizeBytes ?? 0);
  const storageGbUsed = Number((storageBytesUsed / 1e9).toFixed(4));
  const tokensUsedMonth = Number(monthlyTokensAgg._sum.totalTokens ?? 0);
  const estSpendMonthUsd = Number((monthlyTokensAgg._sum.costUsd ?? 0).toFixed(4));

  return NextResponse.json(
    {
      success: true,
      data: {
        organization: org,
        activePlan: activePlanSpec,
        plans,
        usage: {
          seatsUsed,
          seatsLimit: activePlanSpec.maxSeats,
          storageGbUsed,
          storageGbLimit: activePlanSpec.maxStorageGb,
          tokensUsedMonth,
          monthlyTokenQuota: activePlanSpec.monthlyTokenQuota,
          workflowRunsMonth: monthlyWorkflows,
          monthlyWorkflowQuota: activePlanSpec.monthlyWorkflowQuota,
          estimatedAiSpendMonthUsd: estSpendMonthUsd,
        },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    organizationId?: string;
    plan?: string;
  } | null;

  const targetOrgId = (body?.organizationId ?? auth.user.orgId).trim();
  if (auth.user.role !== "SYSTEM" && targetOrgId !== auth.user.orgId) {
    return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const nextPlan = (body?.plan ?? "").trim().toUpperCase();
  if (!["FREE", "PRO", "ENTERPRISE"].includes(nextPlan)) {
    return NextResponse.json(
      { success: false, error: "Plan must be FREE, PRO, or ENTERPRISE." },
      { status: 400 },
    );
  }

  const updated = await prisma.organization.update({
    where: { id: targetOrgId },
    data: { plan: nextPlan },
    select: { id: true, name: true, plan: true, updatedAt: true },
  });

  await logSecurityEvent({
    userId: auth.user.sub,
    organizationId: targetOrgId,
    email: auth.user.email,
    event: "admin.billing_plan_updated",
    ipAddress,
    userAgent,
    metadata: { organizationId: targetOrgId, plan: nextPlan },
  });

  return NextResponse.json({ success: true, data: updated });
}
