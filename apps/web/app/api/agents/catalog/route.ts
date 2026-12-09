import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/agents/catalog
 * Returns the live Python specialist agent registry with capabilities, policies, and metrics.
 */
export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  return proxyToUpstream({
    service: "ai-service",
    path: "/api/v1/agents/registry",
    req,
    user: auth.user,
    method: "GET",
    timeoutMs: 8_000,
    maxGetRetries: 2,
    requestId,
  });
}
