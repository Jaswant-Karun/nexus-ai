export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { answerKnowledgeQuestion } from "@/lib/document-pipeline";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => null)) as {
    query?: string;
    topK?: number;
    mode?: "hybrid" | "semantic" | "keyword";
    minScore?: number;
    rerank?: boolean;
    model?: string;
  } | null;

  const query = body?.query?.trim();
  if (!query || query.length < 2) {
    return NextResponse.json(
      { success: false, error: "query (min 2 characters) is required" },
      { status: 400 },
    );
  }

  try {
    const qa = await answerKnowledgeQuestion({
      query,
      organizationId: auth.user.orgId,
      userId: auth.user.sub,
      mode: body?.mode ?? "hybrid",
      topK: Math.min(Math.max(body?.topK ?? 5, 1), 15),
      minScore: typeof body?.minScore === "number" ? body.minScore : 0.18,
      rerank: body?.rerank ?? true,
      model: body?.model ?? "auto",
    });

    return NextResponse.json({ success: true, data: qa });
  } catch (err) {
    const status = (err as { statusCode?: number })?.statusCode ?? 500;
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : "Failed to answer question" },
      { status },
    );
  }
}
