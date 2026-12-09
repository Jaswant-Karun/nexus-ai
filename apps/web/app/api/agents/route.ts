export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const agents = await prisma.agent.findMany({
      where: { organizationId: auth.user.orgId },
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: { select: { name: true, email: true } },
        _count: { select: { conversations: true } },
      },
    });

    return NextResponse.json({ success: true, data: agents });
  } catch (err) {
    console.error("[agents GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, { roles: ["ADMIN", "MEMBER", "SYSTEM"] });
    if (!auth.ok) return auth.response;

    const body = (await req.json()) as {
      name: string;
      description: string;
      config?: Record<string, unknown>;
    };

    if (!body.name?.trim() || !body.description?.trim()) {
      return NextResponse.json(
        { success: false, error: "name and description are required" },
        { status: 400 },
      );
    }

    const agent = await prisma.agent.create({
      data: {
        name: body.name.trim(),
        description: body.description.trim(),
        status: "ACTIVE",
        config: (body.config ?? {}) as never,
        organizationId: auth.user.orgId,
        createdById: auth.user.sub,
      },
    });

    return NextResponse.json({ success: true, data: agent }, { status: 201 });
  } catch (err) {
    console.error("[agents POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
