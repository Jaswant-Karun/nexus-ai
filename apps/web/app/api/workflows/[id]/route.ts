export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  normalizeDagEdges,
  normalizeDagNodes,
  validateWorkflowDag,
} from "@/lib/workflow-schemas";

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
      include: {
        createdBy: { select: { name: true, email: true } },
        versions: {
          orderBy: { version: "desc" },
          take: 25,
          include: { createdBy: { select: { name: true, email: true } } },
        },
        schedules: { orderBy: { createdAt: "desc" } },
        executions: {
          orderBy: { startedAt: "desc" },
          take: 20,
          include: {
            triggeredBy: { select: { name: true, email: true } },
          },
        },
      },
    });

    if (!workflow) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    const dag = validateWorkflowDag(
      normalizeDagNodes(workflow.nodes),
      normalizeDagEdges(workflow.edges),
    );

    return NextResponse.json({ success: true, data: { ...workflow, dagValidation: dag } });
  } catch (err) {
    console.error("[workflows/:id GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const existing = await prisma.workflow.findFirst({
      where: { id, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    const body = (await req.json()) as Partial<{
      name: string;
      description: string;
      status: string;
      nodes: unknown[];
      edges: unknown[];
      inputSchema: Record<string, unknown> | null;
      outputSchema: Record<string, unknown> | null;
      settings: Record<string, unknown> | null;
      changelog: string;
    }>;

    const nextNodes = body.nodes !== undefined ? normalizeDagNodes(body.nodes) : normalizeDagNodes(existing.nodes);
    const nextEdges = body.edges !== undefined ? normalizeDagEdges(body.edges) : normalizeDagEdges(existing.edges);

    if ((body.nodes !== undefined || body.edges !== undefined) && nextNodes.length > 0) {
      const dag = validateWorkflowDag(nextNodes, nextEdges);
      if (!dag.valid) {
        return NextResponse.json(
          { success: false, error: dag.errors.join(" "), errors: dag.errors, cycleNodes: dag.cycleNodes },
          { status: 400 },
        );
      }
    }

    const graphOrSchemaChanged =
      body.nodes !== undefined ||
      body.edges !== undefined ||
      body.inputSchema !== undefined ||
      body.outputSchema !== undefined;

    const nextVersion = graphOrSchemaChanged ? existing.version + 1 : existing.version;

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.workflow.update({
        where: { id },
        data: {
          ...(body.name && { name: body.name.trim() }),
          ...(body.description !== undefined && { description: body.description }),
          ...(body.status && { status: body.status as never }),
          ...(body.nodes !== undefined && { nodes: nextNodes as never }),
          ...(body.edges !== undefined && { edges: nextEdges as never }),
          ...(body.inputSchema !== undefined && { inputSchema: body.inputSchema as never }),
          ...(body.outputSchema !== undefined && { outputSchema: body.outputSchema as never }),
          ...(body.settings !== undefined && { settings: body.settings as never }),
          version: nextVersion,
        },
      });

      if (graphOrSchemaChanged) {
        await tx.workflowVersion.create({
          data: {
            workflowId: saved.id,
            version: nextVersion,
            name: saved.name,
            description: saved.description,
            nodes: saved.nodes as never,
            edges: saved.edges as never,
            inputSchema: (saved.inputSchema ?? undefined) as never,
            outputSchema: (saved.outputSchema ?? undefined) as never,
            changelog: body.changelog?.trim() || `Updated workflow to v${nextVersion}`,
            createdById: auth.user.sub,
          },
        });
      }

      return saved;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[workflows/:id PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const existing = await prisma.workflow.findFirst({
      where: { id, organizationId: auth.user.orgId },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Workflow not found" }, { status: 404 });
    }

    await prisma.workflow.delete({ where: { id } });
    return NextResponse.json({ success: true, message: "Workflow deleted" });
  } catch (err) {
    console.error("[workflows/:id DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
