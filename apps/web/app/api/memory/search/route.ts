export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { MemoryAccessError, searchMemoriesSemanticHybrid } from "@/lib/memory-service";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      query?: string;
      scope?: string;
      projectId?: string;
      conversationId?: string;
      limit?: number;
    };

    const query = body.query?.trim() ?? "";
    if (query.length < 2) {
      return NextResponse.json({ success: false, error: "query must be at least 2 characters" }, { status: 400 });
    }

    const hits = await searchMemoriesSemanticHybrid({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      query,
      scope: body.scope,
      projectId: body.projectId,
      conversationId: body.conversationId,
      limit: body.limit ?? 10,
    });

    return NextResponse.json({ success: true, data: hits });
  } catch (err) {
    if (err instanceof MemoryAccessError) {
      return NextResponse.json({ success: false, error: err.message }, { status: err.status });
    }
    console.error("[memory/search POST]", err);
    return NextResponse.json({ success: false, error: "Memory semantic search failed" }, { status: 500 });
  }
}
