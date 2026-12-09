import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/agents/run
 * Validates task/agent_type and executes a registered NEXUS AI agent through ai-service.
 */
export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  let body: {
    agent_type?: string;
    task?: string;
    context?: string;
    documents?: string[];
    data?: Record<string, unknown>;
    model?: string;
    temperature?: number;
    strategy?: string;
    top_k?: number;
    max_steps?: number;
    timeout_seconds?: number;
    max_retries?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON payload" }, { status: 400 });
  }

  const agentType = (body.agent_type ?? "").trim().toLowerCase();
  const task = (body.task ?? "").trim();
  if (!agentType || !task) {
    return NextResponse.json(
      { success: false, error: "agent_type and task are required" },
      { status: 400 },
    );
  }

  return proxyToUpstream({
    service: "ai-service",
    path: "/api/v1/agents/run",
    req,
    user: auth.user,
    method: "POST",
    body: {
      agent_type: agentType,
      task,
      context: body.context ?? "",
      documents: Array.isArray(body.documents) ? body.documents : [],
      data: body.data ?? {},
      model: body.model ?? "auto",
      ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
      ...(body.strategy ? { strategy: body.strategy } : {}),
      ...(body.top_k !== undefined ? { top_k: body.top_k } : {}),
      ...(body.max_steps !== undefined ? { max_steps: body.max_steps } : {}),
      ...(body.timeout_seconds !== undefined ? { timeout_seconds: body.timeout_seconds } : {}),
      ...(body.max_retries !== undefined ? { max_retries: body.max_retries } : {}),
    },
    timeoutMs: 65_000,
    requestId,
  });
}
