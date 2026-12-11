import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const search = req.nextUrl.searchParams.get("search")?.trim() ?? "";
    const projectId = req.nextUrl.searchParams.get("projectId")?.trim() || undefined;
    const archivedParam = (req.nextUrl.searchParams.get("archived") ?? "false").toLowerCase();
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? 50), 1), 100);

    const archivedFilter =
      archivedParam === "all"
        ? undefined
        : archivedParam === "true"
          ? true
          : false;

    const conversations = await prisma.conversation.findMany({
      where: {
        userId: user.sub,
        ...(projectId ? { projectId } : {}),
        ...(archivedFilter !== undefined ? { archived: archivedFilter } : {}),
        ...(search
          ? {
              OR: [
                { title: { contains: search, mode: "insensitive" } },
                {
                  messages: {
                    some: {
                      content: { contains: search, mode: "insensitive" },
                    },
                  },
                },
              ],
            }
          : {}),
      },
      orderBy: [{ pinned: "desc" }, { lastMessageAt: "desc" }],
      take: limit,
      include: {
        agent: { select: { id: true, name: true, avatar: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { role: true, content: true, createdAt: true, model: true },
        },
        _count: { select: { messages: true } },
      },
    });

    return NextResponse.json({ success: true, data: conversations });
  } catch (err) {
    console.error("[conversations GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const user = auth.user;

    const body = (await req.json().catch(() => ({}))) as {
      agentId?: string | null;
      projectId?: string | null;
      title?: string;
      model?: string;
    };

    const title = (body.title ?? "New Conversation").trim().slice(0, 120) || "New Conversation";

    const conversation = await prisma.conversation.create({
      data: {
        title,
        agentId: body.agentId ?? null,
        projectId: body.projectId?.trim() || null,
        model: body.model?.trim() || "auto",
        userId: user.sub,
      },
      include: {
        agent: { select: { id: true, name: true, avatar: true } },
        _count: { select: { messages: true } },
      },
    });

    return NextResponse.json({ success: true, data: conversation }, { status: 201 });
  } catch (err) {
    console.error("[conversations POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
