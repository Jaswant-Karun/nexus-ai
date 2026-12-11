export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  computeNextCronRun,
  describeCronExpression,
  validateCronExpression,
} from "@/lib/workflow-cron";

interface RouteParams {
  params: Promise<{ scheduleId: string }>;
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { scheduleId } = await params;
    const existing = await prisma.workflowSchedule.findFirst({
      where: { id: scheduleId, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Schedule not found" }, { status: 404 });
    }

    const body = (await req.json().catch(() => ({}))) as Partial<{
      name: string;
      cronExpr: string;
      timezone: string;
      enabled: boolean;
      inputPayload: Record<string, unknown>;
    }>;

    let nextRunAt = existing.nextRunAt;
    if (body.cronExpr) {
      const check = validateCronExpression(body.cronExpr);
      if (!check.valid) {
        return NextResponse.json({ success: false, error: check.error }, { status: 400 });
      }
      nextRunAt = computeNextCronRun(body.cronExpr);
    }

    const updated = await prisma.workflowSchedule.update({
      where: { id: scheduleId },
      data: {
        ...(body.name ? { name: body.name.trim() } : {}),
        ...(body.cronExpr ? { cronExpr: body.cronExpr.trim(), nextRunAt } : {}),
        ...(body.timezone ? { timezone: body.timezone.trim() } : {}),
        ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
        ...(body.inputPayload !== undefined ? { inputPayload: body.inputPayload as never } : {}),
      },
      include: {
        workflow: { select: { id: true, name: true, status: true, version: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: { ...updated, humanReadable: describeCronExpression(updated.cronExpr) },
    });
  } catch (err) {
    console.error("[workflow schedule PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { scheduleId } = await params;
    const existing = await prisma.workflowSchedule.findFirst({
      where: { id: scheduleId, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Schedule not found" }, { status: 404 });
    }

    await prisma.workflowSchedule.delete({ where: { id: scheduleId } });
    return NextResponse.json({ success: true, message: "Schedule deleted" });
  } catch (err) {
    console.error("[workflow schedule DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

