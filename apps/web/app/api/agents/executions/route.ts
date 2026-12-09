import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/agents/executions
 * Returns live persisted agent executions and aggregated performance telemetry.
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const search = req.nextUrl.search || "";
  return proxyToUpstream({
    service: "ai-service",
    path: `/api/v1/agents/executions${search}`,
    req,
    user: auth.user,
    method: "GET",
    timeoutMs: 8_000,
    maxGetRetries: 1,
    requestId,
  });
}
