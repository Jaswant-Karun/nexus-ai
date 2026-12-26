export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { checkRateLimit, getClientContext } from "@/lib/rate-limit";
import { logSecurityEvent } from "@/lib/audit";
import { startWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`wf-exec:${auth.user.sub}`, 30, 60_000);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: `Execution rate limit exceeded. Retry in ${rate.retryAfterSeconds}s.` },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } },
      );
    }

    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      input?: Record<string, unknown>;
      triggerType?: string;
      wait?: boolean;
      idempotencyKey?: string;
      preventDuplicateActive?: boolean;
    };

    const idempotencyKey =
      req.headers.get("idempotency-key")?.trim() || body.idempotencyKey?.trim() || undefined;

    const execution = await startWorkflowExecution({
      workflowId: id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      input: body.input ?? {},
      triggerType: body.triggerType ?? "manual",
      wait: body.wait !== false,
      idempotencyKey,
      preventDuplicateActive: body.preventDuplicateActive === true,
    });

    const { ipAddress, userAgent } = getClientContext(req);
    await logSecurityEvent({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      email: auth.user.email,
      event: "WORKFLOW_EXECUTED",
      ipAddress,
      userAgent,
      metadata: {
        workflowId: id,
        executionId: execution?.id ?? null,
        status: execution?.status ?? null,
      },
    }).catch(() => {});

    const status = body.wait === false ? 202 : 200;
    return NextResponse.json({ success: true, data: execution }, { status });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to execute workflow";
    const status = msg === "Workflow not found." ? 404 : msg.includes("validation") || msg.includes("Cycle") || msg.includes("Workflow must") ? 400 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}

