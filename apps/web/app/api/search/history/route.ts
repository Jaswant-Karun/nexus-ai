export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  try {
    const logs = await prisma.searchLog.findMany({
      where: {
        userId: auth.user.sub,
        organizationId: auth.user.orgId,
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    });
    return NextResponse.json({ success: true, data: logs });
  } catch (err) {
    console.error("[api/search/history GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load search history" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER"], scope: "search:read" });
  if (!auth.ok) return auth.response;

  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      await prisma.searchLog.deleteMany({
        where: { id, userId: auth.user.sub, organizationId: auth.user.orgId },
      });
    } else {
      await prisma.searchLog.deleteMany({
        where: { userId: auth.user.sub, organizationId: auth.user.orgId },
      });
    }
    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error("[api/search/history DELETE]", err);
    return NextResponse.json({ success: false, error: "Failed to clear search history" }, { status: 500 });
  }
}
