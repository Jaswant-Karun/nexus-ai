/**
 * /api/ai/[...path] — BFF proxy to the FastAPI AI service.
 * Handles authentication, per-user rate limiting, X-Request-Id propagation,
 * bounded GET retries, streaming SSE responses, and graceful 503/504 errors.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { apiError } from "@/lib/api-response";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const maxDuration = 120;

type Params = { params: Promise<{ path: string[] }> };

async function proxy(req: NextRequest, { params }: Params): Promise<NextResponse | Response> {
  const requestId = resolveRequestId(req);
  const { ipAddress } = getClientContext(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const rate = checkRateLimit(`ai-proxy:${auth.user.sub}:${ipAddress}`, 90, 60_000);
  if (!rate.allowed) {
    return apiError(
      `Too many AI requests. Retry in ${rate.retryAfterSeconds}s.`,
      429,
      undefined,
      { requestId, code: "RATE_LIMITED", headers: { "Retry-After": String(rate.retryAfterSeconds) } },
    );
  }

  const { path } = await params;
  const cleanSegments = path.filter(Boolean);
  if (cleanSegments.length === 0) {
    return apiError("AI endpoint path is required.", 400, undefined, { requestId, code: "BAD_REQUEST" });
  }

  const joined = cleanSegments.join("/");
  if (
    joined.startsWith("api/v1/nexus-agent/export-training-data") ||
    joined.startsWith("nexus-agent/export-training-data") ||
    joined.startsWith("api/v1/nexus-agent/test") ||
    joined.startsWith("nexus-agent/test")
  ) {
    const adminAuth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"], scope: "training:export" });
    if (!adminAuth.ok) return adminAuth.response;
  }

  const searchStr = req.nextUrl.search ?? "";
  const isGet = req.method === "GET" || req.method === "HEAD";
  let body: string | null = null;
  if (!isGet) {
    body = await req.text().catch(() => null);
  }

  return proxyToUpstream({
    service: "ai-service",
    path: `/${joined}${searchStr}`,
    req,
    user: auth.user,
    body,
    timeoutMs: 120_000,
    maxGetRetries: 2,
    requestId,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
