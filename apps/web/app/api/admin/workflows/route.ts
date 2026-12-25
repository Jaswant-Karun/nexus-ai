import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { cancelWorkflowExecution, retryWorkflowExecution } from "@/lib/workflow-engine";
import { logSecurityEvent } from "@/lib/audit";
import { getClientContext } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const statusFilter = (req.nextUrl.searchParams.get("status") ?? "").trim().toUpperCase();
  const orgWhere = { organizationId: auth.user.orgId };

  const [workflows, executions, schedules] = await Promise.all([
    prisma.workflow.findMany({
      where: orgWhere,
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        status: true,
        version: true,
        updatedAt: true,
        createdBy: { select: { name: true, email: true } },
        _count: { select: { executions: true, schedules: true } },
      },
    }),
    prisma.workflowExecution.findMany({
      where: {
        ...orgWhere,
        ...(statusFilter && statusFilter !== "ALL" ? { status: statusFilter as never } : {}),
      },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: {
        id: true,
        workflowId: true,
        status: true,
        triggerType: true,
        totalNodes: true,
        completedNodes: true,
        failedNodes: true,
        durationMs: true,
        tokensUsed: true,
        costUsd: true,
        error: true,
        startedAt: true,
        completedAt: true,
        workflow: { select: { name: true } },
        triggeredBy: { select: { name: true, email: true } },
      },
    }),
    prisma.workflowSchedule.findMany({
      where: orgWhere,
      orderBy: { nextRunAt: "asc" },
      take: 30,
      include: { workflow: { select: { name: true } } },
    }),
  ]);

  return NextResponse.json(
    {
      success: true,
      data: {
        workflows,
        executions,
        schedules,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;
  const { ipAddress, userAgent } = getClientContext(req);

  const body = (await req.json().catch(() => null)) as {
    action?: "cancel" | "retry" | "toggle_schedule";
    executionId?: string;
    scheduleId?: string;
    enabled?: boolean;
  } | null;

  if (!body?.action) {
    return NextResponse.json({ success: false, error: "action is required" }, { status: 400 });
  }

  if (body.action === "cancel" && body.executionId) {
    const detail = await cancelWorkflowExecution(body.executionId, auth.user.orgId);
    if (!detail) {
      return NextResponse.json({ success: false, error: "Execution not found" }, { status: 404 });
    }
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.workflow_cancelled",
      ipAddress,
      userAgent,
      metadata: { executionId: body.executionId },
    });
    return NextResponse.json({ success: true, data: detail });
  }

  if (body.action === "retry" && body.executionId) {
    const detail = await retryWorkflowExecution(body.executionId, auth.user.orgId, auth.user.sub);
    if (!detail) {
      return NextResponse.json({ success: false, error: "Execution not found" }, { status: 404 });
    }
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.workflow_retried",
      ipAddress,
      userAgent,
      metadata: { executionId: body.executionId },
    });
    return NextResponse.json({ success: true, data: detail });
  }

  if (body.action === "toggle_schedule" && body.scheduleId) {
    const existing = await prisma.workflowSchedule.findFirst({
      where: { id: body.scheduleId, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Schedule not found" }, { status: 404 });
    }
    const updated = await prisma.workflowSchedule.update({
      where: { id: existing.id },
      data: { enabled: typeof body.enabled === "boolean" ? body.enabled : !existing.enabled },
    });
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "admin.workflow_schedule_toggled",
      ipAddress,
      userAgent,
      metadata: { scheduleId: updated.id, enabled: updated.enabled },
    });
    return NextResponse.json({ success: true, data: updated });
  }

  return NextResponse.json({ success: false, error: "Unsupported workflow admin action" }, { status: 400 });
}
