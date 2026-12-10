export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  try {
    const saved = await prisma.savedSearch.findMany({
      where: { userId: auth.user.sub, organizationId: auth.user.orgId },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    return NextResponse.json({ success: true, data: saved });
  } catch (err) {
    console.error("[api/search/saved GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load saved queries" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      title?: string;
      query?: string;
      mode?: string;
      filters?: Record<string, unknown>;
    };

    const query = body.query?.trim();
    const title = body.title?.trim() || query;
    if (!query || query.length < 2 || !title) {
      return NextResponse.json({ success: false, error: "query (min 2 chars) is required" }, { status: 400 });
    }

    const created = await prisma.savedSearch.create({
      data: {
        userId: auth.user.sub,
        organizationId: auth.user.orgId,
        title: title.slice(0, 160),
        query: query.slice(0, 500),
        mode: body.mode?.trim() || "all",
        filters: (body.filters as object | undefined) ?? undefined,
      },
    });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err) {
    console.error("[api/search/saved POST]", err);
    return NextResponse.json({ success: false, error: "Failed to save search query" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ success: false, error: "id is required" }, { status: 400 });
  }

  try {
    await prisma.savedSearch.deleteMany({
      where: { id, userId: auth.user.sub, organizationId: auth.user.orgId },
    });
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[api/search/saved DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to delete saved query" }, { status: 500 });
  }
}
