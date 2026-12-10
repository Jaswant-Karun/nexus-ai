import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  return proxyToUpstream({
    service: "core-api",
    path: `/v1/orchestration/executions/${encodeURIComponent(id)}`,
    req,
    user: auth.user,
    method: "GET",
    timeoutMs: 10_000,
    maxGetRetries: 1,
    requestId,
  });
}
