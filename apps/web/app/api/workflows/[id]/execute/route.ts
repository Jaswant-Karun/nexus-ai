export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { startWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      input?: Record<string, unknown>;
      triggerType?: string;
      wait?: boolean;
    };

    const execution = await startWorkflowExecution({
      workflowId: id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      input: body.input ?? {},
      triggerType: body.triggerType ?? "manual",
      wait: body.wait !== false,
    });

    const status = body.wait === false ? 202 : 200;
    return NextResponse.json({ success: true, data: execution }, { status });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to execute workflow";
    const status = msg === "Workflow not found." ? 404 : msg.includes("validation") || msg.includes("Cycle") || msg.includes("Workflow must") ? 400 : 500;
    return NextResponse.json({ success: false, error: msg }, { status });
  }
}

