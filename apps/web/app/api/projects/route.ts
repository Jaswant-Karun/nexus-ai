export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

function formatProject(
  p: {
    id: string;
    name: string;
    description: string;
    status: string;
    progress: number;
    organizationId: string;
    ownerId: string;
    createdAt: Date;
    updatedAt: Date;
    owner?: { name: string | null; email: string };
    members?: Array<{ role: string; userId: string; user?: { name: string | null; email: string } }>;
    _count?: { memories?: number; members?: number };
  },
  currentUserId: string,
) {
  const memberNames = (p.members ?? []).map((m) => m.user?.name || m.user?.email || m.userId);
  const myMembership = (p.members ?? []).find((m) => m.userId === currentUserId);
  const myRole = p.ownerId === currentUserId ? "OWNER" : myMembership?.role ?? "VIEWER";

  return {
    id: p.id,
    name: p.name,
    desc: p.description,
    description: p.description,
    status: p.status,
    progress: p.progress,
    tasksCount: p._count?.memories ?? 0,
    memoriesCount: p._count?.memories ?? 0,
    membersCount: p._count?.members ?? memberNames.length,
    members: memberNames.length > 0 ? memberNames : [p.owner?.name || p.owner?.email || "Owner"],
    role: myRole,
    organizationId: p.organizationId,
    ownerId: p.ownerId,
    updated: p.updatedAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    createdAt: p.createdAt.toISOString(),
  };
}

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const projects = await prisma.project.findMany({
      where: {
        organizationId: auth.user.orgId,
        OR: [
          { ownerId: auth.user.sub },
          { members: { some: { userId: auth.user.sub } } },
        ],
      },
      include: {
        owner: { select: { name: true, email: true } },
        members: {
          include: { user: { select: { name: true, email: true } } },
        },
        _count: { select: { memories: true, members: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      data: projects.map((p) => formatProject(p, auth.user.sub)),
    });
  } catch (err) {
    console.error("[projects GET]", err);
    return NextResponse.json({ success: false, error: "Failed to load projects" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      name?: string;
      desc?: string;
      description?: string;
      status?: string;
      progress?: number;
    };

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ success: false, error: "Project name is required" }, { status: 400 });
    }

    const created = await prisma.project.create({
      data: {
        name,
        description: (body.description ?? body.desc ?? "").trim(),
        status: body.status?.trim() || "Active",
        progress: typeof body.progress === "number" ? Math.max(0, Math.min(100, Math.round(body.progress))) : 0,
        organizationId: auth.user.orgId,
        ownerId: auth.user.sub,
        members: {
          create: {
            userId: auth.user.sub,
            role: "OWNER",
          },
        },
      },
      include: {
        owner: { select: { name: true, email: true } },
        members: {
          include: { user: { select: { name: true, email: true } } },
        },
        _count: { select: { memories: true, members: true } },
      },
    });

    return NextResponse.json({ success: true, data: formatProject(created, auth.user.sub) }, { status: 201 });
  } catch (err) {
    console.error("[projects POST]", err);
    return NextResponse.json({ success: false, error: "Failed to create project" }, { status: 500 });
  }
}
