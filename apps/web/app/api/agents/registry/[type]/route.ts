import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ type: string }>;
}

/**
 * GET /api/agents/registry/[type]
 * Fetches a single registered agent spec, telemetry metrics, and recent executions.
 */
export async function GET(req: NextRequest, { params }: RouteParams) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const { type } = await params;
  const cleanType = encodeURIComponent(type.trim().toLowerCase());

  return proxyToUpstream({
    service: "ai-service",
    path: `/api/v1/agents/${cleanType}`,
    req,
    user: auth.user,
    method: "GET",
    timeoutMs: 8_000,
    maxGetRetries: 1,
    requestId,
  });
}

/**
 * PATCH /api/agents/registry/[type]
 * Persists agent configuration overrides (enabled, default_model, temperature, timeout, retries, permissions).
 */
export async function PATCH(req: NextRequest, { params }: RouteParams) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const { type } = await params;
  const cleanType = encodeURIComponent(type.trim().toLowerCase());

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  return proxyToUpstream({
    service: "ai-service",
    path: `/api/v1/agents/${cleanType}`,
    req,
    user: auth.user,
    method: "PATCH",
    body,
    timeoutMs: 8_000,
    requestId,
  });
}
