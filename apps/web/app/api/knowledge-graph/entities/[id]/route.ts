export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { assertProjectAccess, MemoryAccessError } from "@/lib/memory-service";
import { prisma } from "@/lib/prisma";
import {
  deleteEntity,
  GraphAccessError,
  updateEntity,
} from "@/lib/knowledge-graph-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const entity = await prisma.knowledgeEntity.findFirst({
      where: { id, organizationId: auth.user.orgId },
      include: {
        outgoing: { include: { object: true } },
        incoming: { include: { subject: true } },
      },
    });
    if (!entity) {
      return NextResponse.json({ success: false, error: "Entity not found" }, { status: 404 });
    }
    if (entity.projectId) {
      await assertProjectAccess(auth.user.sub, auth.user.orgId, entity.projectId, "read");
    }
    return NextResponse.json({ success: true, data: entity });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities/[id] GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load entity" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      label?: string;
      category?: string;
      attributes?: Record<string, unknown>;
      source?: string;
      confidence?: number;
    };

    const updated = await updateEntity({
      id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      label: body.label,
      category: body.category,
      attributes: body.attributes,
      source: body.source,
      confidence: body.confidence,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities/[id] PATCH]", err);
    return NextResponse.json({ success: false, error: "Failed to update entity" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    await deleteEntity({
      id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
    });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities/[id] DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete entity" }, { status: 500 });
  }
}
