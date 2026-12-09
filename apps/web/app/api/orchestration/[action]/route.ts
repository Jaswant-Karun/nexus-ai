import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { apiError } from "@/lib/api-response";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const maxDuration = 120;

const ALLOWED_ACTIONS = new Set(["plan", "execute", "report"]);

type Params = { params: Promise<{ action: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const requestId = resolveRequestId(req);
  const { ipAddress } = getClientContext(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`orchestration:${auth.user.sub}:${ipAddress}`, 30, 60_000);
  if (!rate.allowed) {
    return apiError(
      `Too many orchestration requests. Retry in ${rate.retryAfterSeconds}s.`,
      429,
      undefined,
      { requestId, code: "RATE_LIMITED", headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { action } = await params;
  if (!ALLOWED_ACTIONS.has(action)) {
    return apiError(`Unsupported orchestration action: ${action}`, 400, undefined, {
      requestId,
      code: "VALIDATION_ERROR",
    });
  }

  let body: { problem?: unknown; context?: unknown; request_id?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return apiError("Invalid JSON request body.", 400, undefined, {
      requestId,
      code: "INVALID_JSON",
    });
  }

  const problem = typeof body.problem === "string" ? body.problem.trim() : "";
  if (problem.length < 10 || problem.length > 4000) {
    return apiError("Problem description must be between 10 and 4000 characters.", 400, undefined, {
      requestId,
      code: "VALIDATION_ERROR",
    });
  }

  const context =
    typeof body.context === "string" && body.context.trim()
      ? body.context.trim().slice(0, 4000)
      : undefined;

  return proxyToUpstream({
    service: "core-api",
    path: `/v1/orchestration/${action}`,
    req,
    user: auth.user,
    method: "POST",
    body: {
      problem,
      ...(context ? { context } : {}),
      request_id: typeof body.request_id === "string" ? body.request_id : requestId,
    },
    timeoutMs: 90_000,
    requestId,
  });
}
