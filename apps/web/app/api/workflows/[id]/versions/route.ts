export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const workflow = await prisma.workflow.findFirst({
      where: { id, organizationId: auth.user.orgId },
      select: { id: true, version: true },
    });
    if (!workflow) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    const versions = await prisma.workflowVersion.findMany({
      where: { workflowId: id },
      orderBy: { version: "desc" },
      include: {
        createdBy: { select: { name: true, email: true } },
      },
    });

    return NextResponse.json({
      success: true,
      data: {
        currentVersion: workflow.version,
        versions,
      },
    });
  } catch (err) {
    console.error("[workflows versions GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

