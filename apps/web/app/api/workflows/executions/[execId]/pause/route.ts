export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { pauseWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ execId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { execId } = await params;
    const updated = await pauseWorkflowExecution(execId, auth.user.orgId);
    if (!updated) {
      return NextResponse.json({ success: false, error: "Workflow execution not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to pause workflow execution";
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
