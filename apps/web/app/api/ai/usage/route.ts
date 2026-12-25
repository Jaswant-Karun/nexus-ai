/**
 * GET /api/ai/usage
 *
 * Returns database-backed AI inference usage statistics (survives restarts):
 *   AI Usage -> Cost -> Provider -> Model -> Tokens -> Latency -> Error Rate -> Pricing Assumptions
 *
 * Query params:
 *   ?range=24h|7d|30d|90d|all
 *   ?from=ISO&to=ISO
 *   ?provider=...&model=...&source=...
 */

import { NextRequest, NextResponse } from "next/server";
import { queryUsageAnalytics } from "@/lib/ai/usage";
import { resolveDateWindow } from "@/lib/analytics-service";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const url = req.nextUrl;
  const window = resolveDateWindow({
    range: url.searchParams.get("range") ?? "30d",
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
  });

  const requestedScope = url.searchParams.get("scope");
  const isCluster =
    requestedScope === "cluster" &&
    (auth.user.role === "ADMIN" || auth.user.role === "SYSTEM");

  const result = await queryUsageAnalytics({
    organizationId: isCluster ? undefined : auth.user.orgId,
    from: window.fromDate ?? undefined,
    to: window.toDate,
    provider: url.searchParams.get("provider") || undefined,
    model: url.searchParams.get("model") || undefined,
    source: url.searchParams.get("source") || undefined,
    limit: 100,
  });

  return NextResponse.json(
    {
      success: true,
      range: {
        preset: window.preset,
        from: window.fromDate ? window.fromDate.toISOString() : null,
        to: window.toDate.toISOString(),
      },
      summary: result.summary,
      byModel: result.byModel,
      bySource: result.bySource,
      recent: result.recent,
      totals: result.totals,
      pricingAssumptions: result.pricingAssumptions,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
