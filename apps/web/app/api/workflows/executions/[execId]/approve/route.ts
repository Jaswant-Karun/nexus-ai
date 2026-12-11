export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { approveWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ execId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { execId } = await params;
    const body = (await req.json().catch(() => ({}))) as {
      decision?: "approve" | "reject";
      note?: string;
      wait?: boolean;
    };

    const decision = body.decision === "reject" ? "reject" : "approve";
    const execution = await approveWorkflowExecution({
      executionId: execId,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      decision,
      note: body.note,
      wait: body.wait !== false,
    });
    if (!execution) {
      return NextResponse.json({ success: false, error: "Workflow execution not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: execution });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to process approval decision";
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}

