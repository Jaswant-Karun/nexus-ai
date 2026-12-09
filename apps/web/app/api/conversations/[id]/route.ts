import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      include: {
        agent: { select: { id: true, name: true, avatar: true } },
        messages: { orderBy: { createdAt: "asc" } },
        memories: {
          orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
          take: 20,
        },
        _count: { select: { messages: true } },
      },
    });

    if (!conversation) {
      return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: conversation });
  } catch (err) {
    console.error("[conversations/[id] GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const existing = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
    }

    const body = (await req.json().catch(() => null)) as {
      title?: string;
      pinned?: boolean;
      archived?: boolean;
      model?: string;
    } | null;

    if (!body) {
      return NextResponse.json({ success: false, error: "Invalid request body" }, { status: 400 });
    }

    const updateData: {
      title?: string;
      pinned?: boolean;
      archived?: boolean;
      model?: string;
    } = {};

    if (typeof body.title === "string") {
      const trimmed = body.title.trim().slice(0, 120);
      if (!trimmed) {
        return NextResponse.json({ success: false, error: "title cannot be empty" }, { status: 400 });
      }
      updateData.title = trimmed;
    }
    if (typeof body.pinned === "boolean") updateData.pinned = body.pinned;
    if (typeof body.archived === "boolean") updateData.archived = body.archived;
    if (typeof body.model === "string" && body.model.trim()) {
      updateData.model = body.model.trim();
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: false, error: "No valid fields to update" }, { status: 400 });
    }

    const updated = await prisma.conversation.update({
      where: { id },
      data: updateData,
      include: {
        _count: { select: { messages: true } },
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[conversations/[id] PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const deleted = await prisma.conversation.deleteMany({
      where: { id, userId: auth.user.sub },
    });

    if (deleted.count === 0) {
      return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, deletedId: id });
  } catch (err) {
    console.error("[conversations/[id] DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
