export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getWorkflowExecutionDetail } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ execId: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { execId } = await params;
    const execution = await getWorkflowExecutionDetail(execId, auth.user.orgId);
    if (!execution) {
      return NextResponse.json({ success: false, error: "Workflow execution not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: execution });
  } catch (err) {
    console.error("[workflow execution detail GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

