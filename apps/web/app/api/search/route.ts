export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  executeUnifiedSearch,
  SearchEngineError,
  type DateRangeFilter,
  type SearchMode,
} from "@/lib/search-engine";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const query = sp.get("q") ?? "";
  const mode = (sp.get("mode") as SearchMode | null) ?? "all";
  const provider = sp.get("provider") ?? "auto";
  const dateRange = (sp.get("dateRange") as DateRangeFilter | null) ?? "all";
  const topK = sp.get("topK") ? Number(sp.get("topK")) : undefined;
  const allowedDomains = sp.get("domains")?.split(",").map((s) => s.trim()).filter(Boolean);

  try {
    const data = await executeUnifiedSearch({
      input: {
        query,
        mode,
        provider,
        dateRange,
        topK,
        allowedDomains,
      },
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      kind: "search",
    });
    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof SearchEngineError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status },
      );
    }
    console.error("[api/search GET]", err);
    return NextResponse.json({ success: false, error: "Search execution failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const data = await executeUnifiedSearch({
      input: {
        query: typeof body.query === "string" ? body.query : "",
        mode: body.mode as SearchMode | undefined,
        provider: typeof body.provider === "string" ? body.provider : undefined,
        topK: typeof body.topK === "number" ? body.topK : undefined,
        dateRange: body.dateRange as DateRangeFilter | undefined,
        allowedDomains: Array.isArray(body.allowedDomains)
          ? body.allowedDomains.map(String)
          : undefined,
        blockedDomains: Array.isArray(body.blockedDomains)
          ? body.blockedDomains.map(String)
          : undefined,
        timeoutMs: typeof body.timeoutMs === "number" ? body.timeoutMs : undefined,
      },
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      kind: "search",
    });
    return NextResponse.json({ success: true, data });
  } catch (err) {
    if (err instanceof SearchEngineError) {
      return NextResponse.json(
        { success: false, error: err.message, code: err.code },
        { status: err.status },
      );
    }
    console.error("[api/search POST]", err);
    return NextResponse.json({ success: false, error: "Search execution failed" }, { status: 500 });
  }
}
