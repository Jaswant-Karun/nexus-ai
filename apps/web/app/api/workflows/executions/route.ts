export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const workflowId = req.nextUrl.searchParams.get("workflowId")?.trim() || undefined;
    const status = req.nextUrl.searchParams.get("status")?.trim().toUpperCase() || undefined;
    const limit = Math.min(
      Math.max(Number.parseInt(req.nextUrl.searchParams.get("limit") ?? "30", 10) || 30, 1),
      100,
    );

    const executions = await prisma.workflowExecution.findMany({
      where: {
        organizationId: auth.user.orgId,
        ...(workflowId ? { workflowId } : {}),
        ...(status ? { status: status as never } : {}),
      },
      orderBy: { startedAt: "desc" },
      take: limit,
      include: {
        workflow: { select: { id: true, name: true, version: true } },
        triggeredBy: { select: { id: true, name: true, email: true } },
      },
    });

    return NextResponse.json({ success: true, data: executions });
  } catch (err) {
    console.error("[workflow executions GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

