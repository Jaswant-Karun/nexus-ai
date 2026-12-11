export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

interface RouteParams {
  params: Promise<{ id: string; version: string }>;
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { id, version } = await params;
    const versionNum = Number.parseInt(version, 10);
    if (!Number.isInteger(versionNum) || versionNum <= 0) {
      return NextResponse.json({ success: false, error: "Invalid version number" }, { status: 400 });
    }

    const workflow = await prisma.workflow.findFirst({
      where: { id, organizationId: auth.user.orgId },
    });
    if (!workflow) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    const target = await prisma.workflowVersion.findUnique({
      where: { workflowId_version: { workflowId: id, version: versionNum } },
    });
    if (!target) {
      return NextResponse.json({ success: false, error: `Version v${versionNum} not found` }, { status: 404 });
    }

    const nextVersion = workflow.version + 1;
    const restored = await prisma.$transaction(async (tx) => {
      const updated = await tx.workflow.update({
        where: { id },
        data: {
          name: target.name,
          description: target.description,
          nodes: target.nodes as never,
          edges: target.edges as never,
          inputSchema: (target.inputSchema ?? undefined) as never,
          outputSchema: (target.outputSchema ?? undefined) as never,
          version: nextVersion,
        },
      });

      await tx.workflowVersion.create({
        data: {
          workflowId: id,
          version: nextVersion,
          name: target.name,
          description: target.description,
          nodes: target.nodes as never,
          edges: target.edges as never,
          inputSchema: (target.inputSchema ?? undefined) as never,
          outputSchema: (target.outputSchema ?? undefined) as never,
          changelog: `Restored from v${versionNum}`,
          createdById: auth.user.sub,
        },
      });

      return updated;
    });

    return NextResponse.json({ success: true, data: restored });
  } catch (err) {
    console.error("[workflows version restore POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

