import { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/api-response";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimitAsync } from "@/lib/rate-limit";
import { resolveRequestId } from "@/lib/backend-client";
import { evaluateHybridExecutionTarget, type HybridDeviceTelemetry } from "@/lib/ai/router";
import type { ChatMessage } from "@/lib/ai/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const rl = await checkRateLimitAsync(`hybrid-route:${auth.user.sub}`, 60, 60_000);
  if (!rl.allowed) {
    return apiError("Rate limit exceeded for hybrid routing.", 429, undefined, {
      requestId,
      code: "RATE_LIMITED",
      headers: { "Retry-After": String(rl.retryAfterSeconds) },
    });
  }

  const body = (await req.json().catch(() => null)) as {
    prompt?: unknown;
    messages?: unknown;
    device?: unknown;
  } | null;

  if (!body) {
    return apiError("Invalid JSON payload.", 400, undefined, { requestId, code: "INVALID_JSON" });
  }

  const messages: ChatMessage[] = Array.isArray(body.messages)
    ? body.messages
        .filter(
          (m): m is { role: "user" | "assistant" | "system"; content: string } =>
            Boolean(m && typeof m === "object" && "content" in m && typeof (m as { content?: unknown }).content === "string"),
        )
        .slice(-20)
        .map((m) => ({
          role: m.role === "assistant" || m.role === "system" ? m.role : "user",
          content: m.content.slice(0, 12_000),
        }))
    : typeof body.prompt === "string" && body.prompt.trim().length > 0
      ? [{ role: "user", content: body.prompt.trim().slice(0, 12_000) }]
      : [];

  if (messages.length === 0) {
    return apiError("A non-empty prompt or messages array is required.", 400, undefined, {
      requestId,
      code: "MISSING_PROMPT",
    });
  }

  const rawDev = (body.device && typeof body.device === "object" ? body.device : {}) as Record<string, unknown>;
  const telemetry: HybridDeviceTelemetry = {
    isSnapdragon: rawDev.isSnapdragon === true,
    npuAvailable: rawDev.npuAvailable === true,
    totalRamMb: typeof rawDev.totalRamMb === "number" ? rawDev.totalRamMb : undefined,
    preferEdge: rawDev.preferEdge === true,
    privacyShield: rawDev.privacyShield === true,
    offline: rawDev.offline === true,
  };

  const decision = evaluateHybridExecutionTarget(messages, telemetry);
  return apiSuccess(decision, 200, { requestId });
}
