import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { proxyToUpstream, resolveRequestId } from "@/lib/backend-client";
import { prisma } from "@/lib/prisma";
import { trackUsageEvent } from "@/lib/ai/usage";
import type { ProviderId } from "@/lib/ai/types";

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

  const startedAt = Date.now();
  const upstreamRes = await proxyToUpstream({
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

  if (process.env.DATABASE_URL?.trim()) {
    const payload = (await upstreamRes.clone().json().catch(() => null)) as {
      execution_id?: string;
      agent?: string;
      agent_type?: string;
      status?: string;
      success?: boolean;
      model_used?: string;
      provider_used?: string;
      tokens_used?: number;
      cost_usd?: number;
      duration_ms?: number;
      retries?: number;
      fallback_used?: boolean;
      error?: string | null;
    } | null;

    if (payload && (payload.execution_id || payload.agent_type)) {
      const success = Boolean(payload.success && upstreamRes.ok);
      const durationMs = Number(payload.duration_ms ?? Date.now() - startedAt);
      const tokensUsed = Number(payload.tokens_used ?? 0);
      const costUsd = Number(payload.cost_usd ?? 0);
      const providerUsed = (payload.provider_used || "unknown") as ProviderId;
      const modelUsed = payload.model_used || body.model || "auto";

      await prisma.agentExecution
        .create({
          data: {
            executionId: payload.execution_id ?? undefined,
            organizationId: auth.user.orgId,
            userId: auth.user.sub,
            agentType: payload.agent_type ?? agentType,
            agentName: payload.agent ?? agentType,
            task: task.slice(0, 2000),
            status: payload.status ?? (success ? "completed" : "failed"),
            success,
            modelUsed,
            providerUsed,
            tokensUsed,
            costUsd,
            durationMs,
            retries: Number(payload.retries ?? 0),
            fallbackUsed: Boolean(payload.fallback_used),
            error: payload.error ?? null,
          },
        })
        .catch(() => undefined);

      void trackUsageEvent({
        timestamp: new Date().toISOString(),
        provider: providerUsed,
        model: modelUsed,
        promptTokens: Math.round(tokensUsed * 0.6),
        completionTokens: Math.max(0, tokensUsed - Math.round(tokensUsed * 0.6)),
        totalTokens: tokensUsed,
        costUsd,
        success,
        latencyMs: Math.round(durationMs),
        organizationId: auth.user.orgId,
        userId: auth.user.sub,
        source: "agent",
        errorMessage: payload.error ?? undefined,
        metadata: { agentType: payload.agent_type ?? agentType, executionId: payload.execution_id },
      });
    }
  }

  return upstreamRes;
}
