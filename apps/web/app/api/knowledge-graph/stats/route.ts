export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { MemoryAccessError } from "@/lib/memory-service";
import { getGraphStats, GraphAccessError } from "@/lib/knowledge-graph-service";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const projectId = req.nextUrl.searchParams.get("projectId");
    const stats = await getGraphStats({
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      projectId,
    });
    return NextResponse.json({ success: true, data: stats });
  } catch (err) {
    if (err instanceof GraphAccessError || err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[knowledge-graph/stats GET]", err);
    return NextResponse.json({ success: false, error: "Failed to compute graph statistics" }, { status: 500 });
  }
}
