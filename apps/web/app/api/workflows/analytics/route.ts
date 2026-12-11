export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const orgId = auth.user.orgId;
    const [totalWorkflows, activeWorkflows, activeSchedules, executions, nodeStats] =
      await Promise.all([
        prisma.workflow.count({ where: { organizationId: orgId } }),
        prisma.workflow.count({ where: { organizationId: orgId, status: "ACTIVE" } }),
        prisma.workflowSchedule.count({ where: { organizationId: orgId, enabled: true } }),
        prisma.workflowExecution.findMany({
          where: { organizationId: orgId },
          orderBy: { startedAt: "desc" },
          take: 250,
          select: {
            id: true,
            status: true,
            durationMs: true,
            tokensUsed: true,
            costUsd: true,
            startedAt: true,
            workflowId: true,
            workflow: { select: { name: true } },
          },
        }),
        prisma.workflowNodeExecution.groupBy({
          by: ["nodeKind"],
          where: { execution: { organizationId: orgId } },
          _count: { _all: true },
          _avg: { durationMs: true },
          _sum: { tokensUsed: true, costUsd: true },
        }),
      ]);

    const totalExecutions = executions.length;
    const completedExecutions = executions.filter((e) => e.status === "COMPLETED").length;
    const failedExecutions = executions.filter((e) => e.status === "FAILED").length;
    const cancelledExecutions = executions.filter((e) => e.status === "CANCELLED").length;
    const pausedApprovals = executions.filter((e) => e.status === "PAUSED_APPROVAL").length;

    const terminalExecutions = completedExecutions + failedExecutions;
    const successRate =
      terminalExecutions > 0
        ? Number(((completedExecutions / terminalExecutions) * 100).toFixed(1))
        : 0;

    const totalDuration = executions.reduce((acc, e) => acc + e.durationMs, 0);
    const avgDurationMs = totalExecutions > 0 ? Math.round(totalDuration / totalExecutions) : 0;
    const totalTokens = executions.reduce((acc, e) => acc + e.tokensUsed, 0);
    const totalCostUsd = Number(
      executions.reduce((acc, e) => acc + e.costUsd, 0).toFixed(4),
    );

    const nodeLatencyByKind = nodeStats
      .map((ns) => ({
        nodeKind: ns.nodeKind,
        count: ns._count._all,
        avgDurationMs: Math.round(ns._avg.durationMs ?? 0),
        totalTokens: ns._sum.tokensUsed ?? 0,
        totalCostUsd: Number((ns._sum.costUsd ?? 0).toFixed(4)),
      }))
      .sort((a, b) => b.avgDurationMs - a.avgDurationMs);

    return NextResponse.json({
      success: true,
      data: {
        totalWorkflows,
        activeWorkflows,
        activeSchedules,
        totalExecutions,
        completedExecutions,
        failedExecutions,
        cancelledExecutions,
        pausedApprovals,
        successRate,
        avgDurationMs,
        totalTokens,
        totalCostUsd,
        nodeLatencyByKind,
        recentExecutions: executions.slice(0, 10),
      },
    });
  } catch (err) {
    console.error("[workflow analytics GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

