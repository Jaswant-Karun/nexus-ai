export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { resolveRequestId } from "@/lib/backend-client";
import { searchKnowledgeDocuments } from "@/lib/document-pipeline";

export async function POST(req: NextRequest) {
  const requestId = resolveRequestId(req);
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    query?: string;
    topK?: number;
    mode?: "hybrid" | "semantic" | "keyword";
    minScore?: number;
    rerank?: boolean;
  } | null;

  const query = body?.query?.trim();
  if (!query || query.length < 2) {
    return NextResponse.json(
      { success: false, error: "query (min 2 characters) is required", requestId },
      { status: 400 },
    );
  }

  try {
    const result = await searchKnowledgeDocuments({
      query,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      operation: "search",
      mode: body?.mode ?? "hybrid",
      topK: Math.min(Math.max(body?.topK ?? 6, 1), 25),
      minScore: typeof body?.minScore === "number" ? body.minScore : 0.14,
      rerank: Boolean(body?.rerank),
    });

    return NextResponse.json({
      success: true,
      requestId,
      mode: result.modeUsed,
      reranked: result.reranked,
      total: result.hits.length,
      hits: result.hits,
    });
  } catch (err) {
    console.error("[knowledge/search POST]", err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Knowledge search failed", requestId },
      { status: 500 },
    );
  }
}
