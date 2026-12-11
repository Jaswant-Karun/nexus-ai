export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  normalizeDagEdges,
  normalizeDagNodes,
  validateWorkflowDag,
} from "@/lib/workflow-schemas";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const workflows = await prisma.workflow.findMany({
      where: { organizationId: auth.user.orgId },
      orderBy: { updatedAt: "desc" },
      include: {
        createdBy: { select: { name: true, email: true } },
        _count: {
          select: { versions: true, executions: true, schedules: true },
        },
        executions: {
          take: 1,
          orderBy: { startedAt: "desc" },
          select: {
            id: true,
            status: true,
            startedAt: true,
            durationMs: true,
            completedNodes: true,
            totalNodes: true,
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: workflows });
  } catch (err) {
    console.error("[workflows GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json()) as {
      name?: string;
      description?: string;
      status?: "ACTIVE" | "INACTIVE" | "DRAFT";
      nodes?: unknown[];
      edges?: unknown[];
      inputSchema?: Record<string, unknown> | null;
      outputSchema?: Record<string, unknown> | null;
      settings?: Record<string, unknown> | null;
      changelog?: string;
    };

    if (!body.name?.trim()) {
      return NextResponse.json({ success: false, error: "name is required" }, { status: 400 });
    }

    const nodes = normalizeDagNodes(body.nodes ?? []);
    const edges = normalizeDagEdges(body.edges ?? []);

    if (nodes.length > 0) {
      const dag = validateWorkflowDag(nodes, edges);
      if (!dag.valid) {
        return NextResponse.json(
          { success: false, error: dag.errors.join(" "), errors: dag.errors, cycleNodes: dag.cycleNodes },
          { status: 400 },
        );
      }
    }

    const workflow = await prisma.$transaction(async (tx) => {
      const created = await tx.workflow.create({
        data: {
          name: body.name!.trim(),
          description: body.description?.trim() ?? "",
          status: body.status ?? "DRAFT",
          version: 1,
          nodes: nodes as never,
          edges: edges as never,
          inputSchema: (body.inputSchema ?? undefined) as never,
          outputSchema: (body.outputSchema ?? undefined) as never,
          settings: (body.settings ?? undefined) as never,
          organizationId: auth.user.orgId,
          createdById: auth.user.sub,
        },
      });

      await tx.workflowVersion.create({
        data: {
          workflowId: created.id,
          version: 1,
          name: created.name,
          description: created.description,
          nodes: nodes as never,
          edges: edges as never,
          inputSchema: (body.inputSchema ?? undefined) as never,
          outputSchema: (body.outputSchema ?? undefined) as never,
          changelog: body.changelog?.trim() || "Initial workflow version",
          createdById: auth.user.sub,
        },
      });

      return created;
    });

    return NextResponse.json({ success: true, data: workflow }, { status: 201 });
  } catch (err) {
    console.error("[workflows POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
