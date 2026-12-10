import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const qs = req.nextUrl.search || "";
  return proxyToUpstream({
    service: "core-api",
    path: `/v1/orchestration/executions${qs}`,
    req,
    user: auth.user,
    method: "GET",
    timeoutMs: 10_000,
    maxGetRetries: 1,
    requestId,
  });
}
