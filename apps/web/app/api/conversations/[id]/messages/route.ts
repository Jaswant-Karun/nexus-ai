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
    const conv = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      select: { id: true },
    });
    if (!conv) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const search = req.nextUrl.searchParams.get("search")?.trim() ?? "";
    const messages = await prisma.message.findMany({
      where: {
        conversationId: id,
        ...(search ? { content: { contains: search, mode: "insensitive" } } : {}),
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ success: true, data: messages });
  } catch (err) {
    console.error("[messages GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const body = (await req.json().catch(() => null)) as {
      role?: string;
      content?: string;
      model?: string;
      provider?: string;
      tokensUsed?: number;
      attachments?: unknown;
      citations?: unknown;
    } | null;

    if (!body?.content?.trim()) {
      return NextResponse.json({ success: false, error: "content is required" }, { status: 400 });
    }

    const conv = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      select: { id: true },
    });
    if (!conv) {
      return NextResponse.json({ success: false, error: "Not found" }, { status: 404 });
    }

    const role = body.role === "assistant" || body.role === "system" ? body.role : "user";
    const message = await prisma.message.create({
      data: {
        conversationId: id,
        role,
        content: body.content.trim(),
        model: body.model ?? null,
        provider: body.provider ?? null,
        tokensUsed: typeof body.tokensUsed === "number" ? body.tokensUsed : null,
        attachments: body.attachments ?? undefined,
        citations: body.citations ?? undefined,
      },
    });

    await prisma.conversation.update({
      where: { id },
      data: { lastMessageAt: new Date() },
    });

    return NextResponse.json({ success: true, data: message }, { status: 201 });
  } catch (err) {
    console.error("[messages POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
