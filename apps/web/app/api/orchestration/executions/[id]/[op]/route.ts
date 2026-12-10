import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { apiError } from "@/lib/api-response";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const maxDuration = 120;

type Params = { params: Promise<{ id: string; op: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const { id, op } = await params;
  if (op !== "cancel" && op !== "retry") {
    return apiError(`Unsupported execution operation: ${op}`, 400, undefined, {
      requestId,
      code: "VALIDATION_ERROR",
    });
  }

  return proxyToUpstream({
    service: "core-api",
    path: `/v1/orchestration/executions/${encodeURIComponent(id)}/${op}`,
    req,
    user: auth.user,
    method: "POST",
    body: {},
    timeoutMs: 110_000,
    requestId,
  });
}
