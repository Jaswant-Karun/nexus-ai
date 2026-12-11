export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { retryWorkflowExecution } from "@/lib/workflow-engine";

interface RouteParams {
  params: Promise<{ execId: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { execId } = await params;
    const body = (await req.json().catch(() => ({}))) as { wait?: boolean };
    const execution = await retryWorkflowExecution(execId, auth.user.orgId, body.wait !== false);
    if (!execution) {
      return NextResponse.json({ success: false, error: "Workflow execution not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: execution });
  } catch (err) {
    console.error("[workflow execution retry POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

