import { prisma } from "@/lib/prisma";

export interface RecalledMemory {
  id: string;
  scope: string;
  key: string | null;
  content: string;
  importance: number;
  createdAt: Date;
}

function tokenizeQuery(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3),
    ),
  );
}

/**
 * Retrieve persistent memories isolated to the authenticated user.
 */
export async function recallMemories(params: {
  userId: string;
  conversationId?: string;
  query: string;
  limit?: number;
}): Promise<RecalledMemory[]> {
  const limit = Math.min(Math.max(params.limit ?? 6, 1), 20);
  const candidates = await prisma.conversationMemory.findMany({
    where: {
      userId: params.userId,
      OR: params.conversationId
        ? [{ conversationId: params.conversationId }, { scope: "long_term" }]
        : [{ scope: "long_term" }],
    },
    orderBy: [{ importance: "desc" }, { createdAt: "desc" }],
    take: 40,
    select: {
      id: true,
      scope: true,
      key: true,
      content: true,
      importance: true,
      createdAt: true,
    },
  });

  if (candidates.length === 0) return [];

  const queryTerms = tokenizeQuery(params.query);
  if (queryTerms.length === 0) {
    return candidates.slice(0, limit);
  }

  const scored = candidates.map((m) => {
    const lower = m.content.toLowerCase();
    const matches = queryTerms.reduce((acc, term) => acc + (lower.includes(term) ? 1 : 0), 0);
    const recencyBoost = 1;
    const score = matches * 4 + m.importance + (m.scope === "session" ? 2 : 0) + recencyBoost;
    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

/**
 * Extract explicit durable facts/preferences or topic anchors from a user turn
 * and persist them cleanly in PostgreSQL.
 */
export async function recordTurnMemories(params: {
  userId: string;
  conversationId: string;
  userMessage: string;
  assistantMessage: string;
}): Promise<void> {
  const userText = params.userMessage.trim();
  if (!userText) return;

  const memoriesToSave: Array<{ scope: "session" | "long_term"; key: string; content: string; importance: number }> = [];

  // Long-term preference / identity cues
  const lower = userText.toLowerCase();
  if (
    lower.includes("my name is ") ||
    lower.includes("i am working on ") ||
    lower.includes("i'm working on ") ||
    lower.includes("remember that ") ||
    lower.includes("always use ") ||
    lower.includes("our stack is ") ||
    lower.includes("my preference")
  ) {
    memoriesToSave.push({
      scope: "long_term",
      key: "user_context",
      content: userText.slice(0, 500),
      importance: 8,
    });
  } else if (userText.length >= 25) {
    // Concise session memory note so follow-ups can recall earlier decisions
    const assistantPreview = params.assistantMessage
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);
    memoriesToSave.push({
      scope: "session",
      key: "turn_anchor",
      content: `Topic: ${userText.slice(0, 180)}${assistantPreview ? ` | Outcome: ${assistantPreview}` : ""}`,
      importance: 5,
    });
  }

  for (const mem of memoriesToSave) {
    const duplicate = await prisma.conversationMemory.findFirst({
      where: {
        userId: params.userId,
        scope: mem.scope,
        conversationId: mem.scope === "session" ? params.conversationId : null,
        content: mem.content,
      },
      select: { id: true },
    });
    if (duplicate) continue;

    await prisma.conversationMemory.create({
      data: {
        userId: params.userId,
        conversationId: mem.scope === "session" ? params.conversationId : null,
        scope: mem.scope,
        key: mem.key,
        content: mem.content,
        importance: mem.importance,
      },
    });
  }

  // Keep a concise rolling conversation summary updated when message count grows
  const totalMessages = await prisma.message.count({
    where: { conversationId: params.conversationId },
  });
  if (totalMessages >= 6 && totalMessages % 4 === 0) {
    const recent = await prisma.message.findMany({
      where: { conversationId: params.conversationId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { role: true, content: true },
    });
    const summaryLines = [...recent]
      .reverse()
      .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content.replace(/\s+/g, " ").trim().slice(0, 140)}`)
      .join("\n");
    await prisma.conversation.update({
      where: { id: params.conversationId },
      data: { summary: summaryLines.slice(0, 1500) },
    });
  }
}
