export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { getWorkflowQueueHealth } from "@/lib/workflow-engine";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const health = await getWorkflowQueueHealth(auth.user.orgId);
    return NextResponse.json({ success: true, data: health });
  } catch (err) {
    console.error("[workflows health GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
