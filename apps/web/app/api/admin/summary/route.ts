import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import { getPlatformAnalytics } from "@/lib/analytics-service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const range = req.nextUrl.searchParams.get("range") ?? "30d";
    const [orgs, report] = await Promise.all([
      prisma.organization.count(),
      getPlatformAnalytics({
        organizationId: user.orgId,
        range,
        scope: "cluster",
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        data: {
          totalUsers: report.users.totalUsers.current,
          activeUsers: report.users.activeUsers.current,
          totalOrgs: orgs,
          totalProjects: report.projects.totalProjects.current,
          totalAgents: report.agents.deployedAgents,
          agentExecutions: report.agents.executions.current,
          totalWorkflows: report.workflows.totalWorkflows,
          workflowExecutions: report.workflows.executions.current,
          workflowSuccessRatePct: report.workflows.successRatePct.value,
          totalFiles: report.documentJobs.storageFiles,
          totalAiJobs: report.documentJobs.completed,
          totalMessages: report.conversations.totalMessages.current,
          totalDocs: report.rag.knowledgeDocs,
          aiRequests: report.ai.requests.current,
          estimatedCostUsd: report.ai.estimatedCostUsd.current,
          errorRatePct: report.ai.errorRatePct.value,
          avgLatencyMs: report.ai.avgLatencyMs.value,
          analytics: report,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[admin/summary GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
