import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id, messageId } = await params;
    const body = (await req.json().catch(() => null)) as {
      rating?: number | null;
      feedback?: number | null;
    } | null;

    const raw = body?.rating !== undefined ? body.rating : body?.feedback;
    if (raw !== 1 && raw !== -1 && raw !== 0 && raw !== null) {
      return NextResponse.json(
        { success: false, error: "Feedback must be 1, -1, 0, or null." },
        { status: 400 },
      );
    }

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      select: { id: true },
    });
    if (!conversation) {
      return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
    }

    const message = await prisma.message.findFirst({
      where: { id: messageId, conversationId: id },
      select: { id: true },
    });
    if (!message) {
      return NextResponse.json({ success: false, error: "Message not found" }, { status: 404 });
    }

    const normalizedFeedback = raw === 0 ? null : raw;
    const updated = await prisma.message.update({
      where: { id: messageId },
      data: { feedback: normalizedFeedback },
      select: { id: true, feedback: true },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error("[message feedback POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
