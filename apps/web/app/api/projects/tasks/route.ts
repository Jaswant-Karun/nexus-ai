export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const sp = req.nextUrl.searchParams;
    const projectId = sp.get("projectId")?.trim();
    const status = sp.get("status")?.trim();
    const q = sp.get("q")?.trim();

    const tasks = await prisma.projectTask.findMany({
      where: {
        organizationId: auth.user.orgId,
        project: {
          OR: [{ ownerId: auth.user.sub }, { members: { some: { userId: auth.user.sub } } }],
        },
        ...(projectId ? { projectId } : {}),
        ...(status && status.toUpperCase() !== "ALL"
          ? { status: status.toUpperCase() as "TODO" | "IN_PROGRESS" | "REVIEW" | "DONE" }
          : {}),
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: "insensitive" } },
                { description: { contains: q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
      },
      orderBy: [{ status: "asc" }, { position: "asc" }, { updatedAt: "desc" }],
      take: 200,
    });

    return NextResponse.json({ success: true, data: tasks });
  } catch (err) {
    console.error("[projects/tasks GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load tasks" }, { status: 500 });
  }
}
