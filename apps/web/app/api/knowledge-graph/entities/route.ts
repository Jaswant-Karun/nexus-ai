export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { MemoryAccessError } from "@/lib/memory-service";
import {
  createOrMergeEntity,
  GraphAccessError,
  listAndSearchEntities,
} from "@/lib/knowledge-graph-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  try {
    const entities = await listAndSearchEntities({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      query: sp.get("q"),
      category: sp.get("category"),
      projectId: sp.get("projectId"),
      limit: sp.get("limit") ? Number(sp.get("limit")) : undefined,
    });
    return NextResponse.json({ success: true, data: entities });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load entities" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      label?: string;
      category?: string;
      attributes?: Record<string, unknown>;
      source?: string;
      sourceDocumentId?: string | null;
      confidence?: number;
      projectId?: string | null;
    };

    if (!body.label?.trim() || !body.category?.trim()) {
      return NextResponse.json({ success: false, error: "label and category are required" }, { status: 400 });
    }

    const result = await createOrMergeEntity({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      label: body.label,
      category: body.category,
      attributes: body.attributes,
      source: body.source,
      sourceDocumentId: body.sourceDocumentId,
      confidence: body.confidence,
      projectId: body.projectId,
    });

    return NextResponse.json(
      { success: true, data: result.entity, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create entity" }, { status: 500 });
  }
}
