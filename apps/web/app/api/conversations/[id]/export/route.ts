import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";

export const runtime = "nodejs";

function safeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "nexus-conversation"
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const format = (req.nextUrl.searchParams.get("format") ?? "md").toLowerCase();
    if (format !== "md" && format !== "json") {
      return NextResponse.json(
        { success: false, error: "Unsupported format. Use 'md' or 'json'." },
        { status: 400 },
      );
    }

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: auth.user.sub },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!conversation) {
      return NextResponse.json({ success: false, error: "Conversation not found" }, { status: 404 });
    }

    const slug = safeSlug(conversation.title);

    if (format === "json") {
      const payload = {
        id: conversation.id,
        title: conversation.title,
        model: conversation.model ?? "auto",
        pinned: conversation.pinned,
        archived: conversation.archived,
        createdAt: conversation.createdAt.toISOString(),
        lastMessageAt: conversation.lastMessageAt.toISOString(),
        exportedAt: new Date().toISOString(),
        messages: conversation.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          model: m.model,
          provider: m.provider,
          tokensUsed: m.tokensUsed,
          feedback: m.feedback,
          attachments: m.attachments,
          citations: m.citations,
          createdAt: m.createdAt.toISOString(),
        })),
      };

      return new NextResponse(JSON.stringify(payload, null, 2), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${slug}.json"`,
        },
      });
    }

    const lines: string[] = [
      `# ${conversation.title}`,
      "",
      `- **Conversation ID:** \`${conversation.id}\``,
      `- **Default Model:** \`${conversation.model ?? "auto"}\``,
      `- **Created:** ${conversation.createdAt.toISOString()}`,
      `- **Exported:** ${new Date().toISOString()}`,
      "",
      "---",
      "",
    ];

    for (const msg of conversation.messages) {
      const speaker =
        msg.role === "user"
          ? "User"
          : `Assistant (${msg.model ?? "NEXUS AI"}${msg.provider ? ` · ${msg.provider}` : ""})`;
      lines.push(`### ${speaker}`);
      lines.push(`*${msg.createdAt.toISOString()}*${msg.tokensUsed ? ` · ${msg.tokensUsed} tokens` : ""}`);
      lines.push("");

      if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
        const names = msg.attachments
          .map((a) => (a && typeof a === "object" && "name" in a ? String((a as { name: unknown }).name) : "file"))
          .join(", ");
        lines.push(`> **Attachments:** ${names}`);
        lines.push("");
      }

      lines.push(msg.content);
      lines.push("");

      if (Array.isArray(msg.citations) && msg.citations.length > 0) {
        lines.push("**Sources Cited:**");
        for (const cite of msg.citations) {
          if (cite && typeof cite === "object") {
            const c = cite as { title?: string; sourceType?: string };
            lines.push(`- [${c.sourceType ?? "source"}] ${c.title ?? "Untitled"}`);
          }
        }
        lines.push("");
      }

      lines.push("---");
      lines.push("");
    }

    return new NextResponse(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${slug}.md"`,
      },
    });
  } catch (err) {
    console.error("[conversations/[id]/export GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
