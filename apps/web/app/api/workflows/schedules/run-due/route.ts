export const dynamic = "force-dynamic";
export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { runDueWorkflowSchedules } from "@/lib/workflow-scheduler";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => ({}))) as {
      scheduleId?: string;
      wait?: boolean;
    };

    const triggered = await runDueWorkflowSchedules({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      scheduleId: body.scheduleId,
      wait: body.wait !== false,
    });

    return NextResponse.json({
      success: true,
      data: {
        triggeredCount: triggered.length,
        triggered,
      },
    });
  } catch (err) {
    console.error("[workflow schedules run-due POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

