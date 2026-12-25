export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { analyticsReportToCsv, getPlatformAnalytics } from "@/lib/analytics-service";

/**
 * GET /api/analytics
 *
 * Returns comprehensive database-backed analytics across all 15 required KPIs,
 * period-over-period comparisons, time-series buckets, and pricing assumptions.
 * Supports:
 *   ?range=24h|7d|30d|90d|all
 *   ?from=ISO&to=ISO
 *   ?scope=organization|cluster (cluster requires ADMIN/SYSTEM)
 *   ?format=json|csv
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const url = req.nextUrl;
    const range = url.searchParams.get("range");
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const format = (url.searchParams.get("format") ?? "json").toLowerCase();
    const requestedScope = url.searchParams.get("scope");

    const scope: "organization" | "cluster" =
      requestedScope === "cluster" && (user.role === "ADMIN" || user.role === "SYSTEM")
        ? "cluster"
        : "organization";

    const report = await getPlatformAnalytics({
      organizationId: user.orgId,
      range,
      from,
      to,
      scope,
    });

    if (format === "csv") {
      const csv = analyticsReportToCsv(report);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="nexus-analytics-${report.range.preset}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          ...report,
          // Backward-compatible summary fields
          kpis: {
            agents: report.agents.deployedAgents,
            workflows: report.workflows.totalWorkflows,
            conversations: report.conversations.totalConversations.current,
            messages: report.conversations.totalMessages.current,
            storageFiles: report.documentJobs.storageFiles,
            storageSizeGB: report.documentJobs.storageSizeGB,
            aiJobs: report.documentJobs.completed,
            knowledgeDocs: report.rag.knowledgeDocs,
          },
          recentAgents: report.agents.recentAgents.map((a) => ({
            id: a.id,
            name: a.name,
            status: a.status,
          })),
          recentWorkflows: report.workflows.recentExecutions.slice(0, 5).map((w) => ({
            id: w.workflowId,
            name: w.workflowName,
            status: w.status,
            updatedAt: w.startedAt,
          })),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[analytics GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
