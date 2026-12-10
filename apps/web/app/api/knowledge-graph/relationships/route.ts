export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { MemoryAccessError } from "@/lib/memory-service";
import {
  createRelationship,
  deleteRelationship,
  GraphAccessError,
  listRelationships,
} from "@/lib/knowledge-graph-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  try {
    const rels = await listRelationships({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      query: sp.get("q"),
      projectId: sp.get("projectId"),
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    });
    return NextResponse.json({ success: true, data: rels });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/relationships GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load relationships" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      subjectId?: string;
      predicate?: string;
      objectId?: string;
      attributes?: Record<string, unknown>;
      source?: string;
      confidence?: number;
      projectId?: string | null;
    };

    if (!body.subjectId || !body.predicate?.trim() || !body.objectId) {
      return NextResponse.json(
        { success: false, error: "subjectId, predicate, and objectId are required" },
        { status: 400 },
      );
    }

    const result = await createRelationship({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      subjectId: body.subjectId,
      predicate: body.predicate,
      objectId: body.objectId,
      attributes: body.attributes,
      source: body.source,
      confidence: body.confidence,
      projectId: body.projectId,
    });

    return NextResponse.json(
      { success: true, data: result.relationship, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/relationships POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create relationship" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
  }

  try {
    await deleteRelationship({
      id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
    });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/relationships DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete relationship" }, { status: 500 });
  }
}
