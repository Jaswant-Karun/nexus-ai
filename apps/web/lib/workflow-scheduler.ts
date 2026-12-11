import { prisma } from "@/lib/prisma";
import { computeNextCronRun } from "@/lib/workflow-cron";
import { startWorkflowExecution } from "@/lib/workflow-engine";

export async function runDueWorkflowSchedules(params: {
  organizationId: string;
  userId: string;
  scheduleId?: string;
  wait?: boolean;
}) {
  const now = new Date();
  const schedules = await prisma.workflowSchedule.findMany({
    where: {
      organizationId: params.organizationId,
      ...(params.scheduleId
        ? { id: params.scheduleId }
        : { enabled: true, nextRunAt: { lte: now } }),
    },
    include: {
      workflow: { select: { id: true, name: true } },
    },
    orderBy: { nextRunAt: "asc" },
  });

  const triggered: Array<{
    scheduleId: string;
    workflowId: string;
    workflowName: string;
    executionId: string | null;
    status: string;
    error?: string;
  }> = [];

  for (const sch of schedules) {
    const nextRun = computeNextCronRun(sch.cronExpr, now);
    try {
      const exec = await startWorkflowExecution({
        workflowId: sch.workflowId,
        organizationId: params.organizationId,
        userId: params.userId,
        input:
          sch.inputPayload && typeof sch.inputPayload === "object" && !Array.isArray(sch.inputPayload)
            ? (sch.inputPayload as Record<string, unknown>)
            : {},
        triggerType: "scheduled",
        wait: params.wait ?? true,
      });

      await prisma.workflowSchedule.update({
        where: { id: sch.id },
        data: {
          lastRunAt: now,
          nextRunAt: nextRun,
          lastStatus: exec?.status ?? "COMPLETED",
          lastExecutionId: exec?.id ?? null,
          runCount: { increment: 1 },
        },
      });

      triggered.push({
        scheduleId: sch.id,
        workflowId: sch.workflowId,
        workflowName: sch.workflow.name,
        executionId: exec?.id ?? null,
        status: exec?.status ?? "COMPLETED",
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.workflowSchedule.update({
        where: { id: sch.id },
        data: {
          lastRunAt: now,
          nextRunAt: nextRun,
          lastStatus: "FAILED",
          runCount: { increment: 1 },
        },
      });
      triggered.push({
        scheduleId: sch.id,
        workflowId: sch.workflowId,
        workflowName: sch.workflow.name,
        executionId: null,
        status: "FAILED",
        error: msg,
      });
    }
  }

  return triggered;
}

