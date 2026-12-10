export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { hasScope, requireAuth } from "@/lib/rbac";
import {
  SearchEngineError,
  synthesizeGroundedResearch,
  type DateRangeFilter,
  type ResearchDepth,
  type SearchMode,
} from "@/lib/search-engine";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"] });
  if (!auth.ok) return auth.response;

  if (!hasScope(auth.user, "research:read") && !hasScope(auth.user, "search:read")) {
    return NextResponse.json(
      { success: false, error: "Forbidden: missing required scope 'research:read' or 'search:read'." },
      { status: 403 },
    );
  }

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const query = typeof body.query === "string"
      ? body.query
      : typeof body.topic === "string"
        ? body.topic
        : "";

    const report = await synthesizeGroundedResearch({
      input: {
        query,
        mode: body.mode as SearchMode | undefined,
        provider: typeof body.provider === "string" ? body.provider : undefined,
        topK: typeof body.topK === "number" ? body.topK : undefined,
        dateRange: body.dateRange as DateRangeFilter | undefined,
        allowedDomains: Array.isArray(body.allowedDomains) ? body.allowedDomains.map(String) : undefined,
        blockedDomains: Array.isArray(body.blockedDomains) ? body.blockedDomains.map(String) : undefined,
        timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
        depth: body.depth as ResearchDepth | undefined,
      },
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
    });

    return NextResponse.json({ success: true, data: report });
  } catch (err) {
    if (err instanceof SearchEngineError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status },
      );
    }
    console.error("[api/research POST]", err);
    return NextResponse.json({ success: false, error: "Research synthesis failed" }, { status: 500 });
  }
}
