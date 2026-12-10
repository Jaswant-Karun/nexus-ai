export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { MemoryAccessError } from "@/lib/memory-service";
import { getEntityNeighbors, GraphAccessError } from "@/lib/knowledge-graph-service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await context.params;
    const depth = Number(req.nextUrl.searchParams.get("depth") ?? 1);
    const data = await getEntityNeighbors({
      entityId: id,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      depth: Number.isFinite(depth) ? depth : 1,
    });
    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/entities/[id]/neighbors GET]", err);
    return NextResponse.json({ success: false, error: "Failed to traverse neighbors" }, { status: 500 });
  }
}
