export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { resumeWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ execId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { execId } = await params;
    const body = (await req.json().catch(() => ({}))) as { wait?: boolean };
    const updated = await resumeWorkflowExecution(execId, auth.user.orgId, body.wait !== false);
    if (!updated) {
      return NextResponse.json({ success: false, error: "Workflow execution not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to resume workflow execution";
    return NextResponse.json({ success: false, error: msg }, { status: 400 });
  }
}
