export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getPlatformAnalytics } from "@/lib/analytics-service";

/**
 * GET /api/dashboard/stats
 * Returns live persistent dashboard metrics (compatible with Web and Mobile Bearer clients).
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const url = req.nextUrl;
    const report = await getPlatformAnalytics({
      organizationId: user.orgId,
      range: url.searchParams.get("range") ?? "30d",
      from: url.searchParams.get("from"),
      to: url.searchParams.get("to"),
      scope: "organization",
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          // Backward-compatible top-level dashboard fields
          activeAgents: report.agents.activeAgents,
          totalAgents: report.agents.deployedAgents,
          activeWorkflows: report.workflows.totalWorkflows,
          totalConversations: report.conversations.totalConversations.current,
          totalMessages: report.conversations.totalMessages.current,
          knowledgeDocs: report.rag.knowledgeDocs,
          storageFiles: report.documentJobs.storageFiles,
          storageSizeGB: report.documentJobs.storageSizeGB,
          aiJobsDone: report.documentJobs.completed,
          recentAgents: report.agents.recentAgents,
          // Full 15-metric real analytics payload
          analytics: report,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[dashboard/stats]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
