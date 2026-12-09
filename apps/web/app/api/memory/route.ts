import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim() || undefined;
    const scope = req.nextUrl.searchParams.get("scope")?.trim() || undefined;

    const memories = await prisma.conversationMemory.findMany({
      where: {
        userId: auth.user.sub,
        ...(conversationId ? { conversationId } : {}),
        ...(scope ? { scope } : {}),
      },
      orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
      take: 50,
    });

    return NextResponse.json({ success: true, data: memories });
  } catch (err) {
    console.error("[memory GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => null)) as {
      content?: string;
      scope?: string;
      key?: string;
      conversationId?: string;
      importance?: number;
    } | null;

    const content = body?.content?.trim();
    if (!content) {
      return NextResponse.json({ success: false, error: "content is required" }, { status: 400 });
    }

    const scope = body?.scope === "long_term" ? "long_term" : "session";
    let conversationId: string | null = null;
    if (body?.conversationId) {
      const conv = await prisma.conversation.findFirst({
        where: { id: body.conversationId, userId: auth.user.sub },
        select: { id: true },
      });
      if (!conv) {
        return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
      }
      conversationId = conv.id;
    }

    const created = await prisma.conversationMemory.create({
      data: {
        userId: auth.user.sub,
        conversationId,
        scope,
        key: body?.key?.trim() || null,
        content: content.slice(0, 2000),
        importance: Math.min(Math.max(Number(body?.importance ?? 5), 1), 10),
      },
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err) {
    console.error("[memory POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const id = req.nextUrl.searchParams.get("id")?.trim();
    const conversationId = req.nextUrl.searchParams.get("conversationId")?.trim();

    if (id) {
      const deleted = await prisma.conversationMemory.deleteMany({
        where: { id, userId: auth.user.sub },
      });
      if (deleted.count === 0) {
        return NextResponse.json({ success: false, error: "Memory not found" }, { status: 404 });
      }
      return NextResponse.json({ success: true, deleted: deleted.count });
    }

    if (conversationId) {
      const deleted = await prisma.conversationMemory.deleteMany({
        where: { conversationId, userId: auth.user.sub },
      });
      return NextResponse.json({ success: true, deleted: deleted.count });
    }

    return NextResponse.json(
      { success: false, error: "Specify memory id or conversationId to delete." },
      { status: 400 },
    );
  } catch (err) {
    console.error("[memory DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
