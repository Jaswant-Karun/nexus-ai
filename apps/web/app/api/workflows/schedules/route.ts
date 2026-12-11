export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  computeNextCronRun,
  describeCronExpression,
  validateCronExpression,
} from "@/lib/workflow-cron";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const schedules = await prisma.workflowSchedule.findMany({
      where: { organizationId: auth.user.orgId },
      orderBy: { createdAt: "desc" },
      include: {
        workflow: { select: { id: true, name: true, status: true, version: true } },
        createdBy: { select: { name: true, email: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: schedules.map((s) => ({
        ...s,
        humanReadable: describeCronExpression(s.cronExpr),
      })),
    });
  } catch (err) {
    console.error("[workflow schedules GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => ({}))) as {
      workflowId?: string;
      name?: string;
      cronExpr?: string;
      timezone?: string;
      enabled?: boolean;
      inputPayload?: Record<string, unknown>;
      nextRunAt?: string;
    };

    if (!body.workflowId?.trim() || !body.cronExpr?.trim()) {
      return NextResponse.json(
        { success: false, error: "workflowId and cronExpr are required" },
        { status: 400 },
      );
    }

    const workflow = await prisma.workflow.findFirst({
      where: { id: body.workflowId.trim(), organizationId: auth.user.orgId },
      select: { id: true, name: true },
    });
    if (!workflow) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    const cronCheck = validateCronExpression(body.cronExpr);
    if (!cronCheck.valid) {
      return NextResponse.json({ success: false, error: cronCheck.error }, { status: 400 });
    }

    const nextRun = body.nextRunAt
      ? new Date(body.nextRunAt)
      : computeNextCronRun(body.cronExpr);

    const schedule = await prisma.workflowSchedule.create({
      data: {
        workflowId: workflow.id,
        organizationId: auth.user.orgId,
        createdById: auth.user.sub,
        name: body.name?.trim() || `${workflow.name} Schedule`,
        cronExpr: body.cronExpr.trim(),
        timezone: body.timezone?.trim() || "UTC",
        enabled: body.enabled ?? true,
        inputPayload: (body.inputPayload ?? {}) as never,
        nextRunAt: nextRun,
      },
      include: {
        workflow: { select: { id: true, name: true, status: true, version: true } },
      },
    });

    return NextResponse.json(
      {
        success: true,
        data: { ...schedule, humanReadable: describeCronExpression(schedule.cronExpr) },
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[workflow schedules POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

