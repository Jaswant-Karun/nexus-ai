import { prisma } from "@/lib/prisma";
import {
  createMemoryEntry,
  getOrCreateMemoryPolicy,
  searchMemoriesSemanticHybrid,
} from "@/lib/memory-service";

export interface RecalledMemory {
  id: string;
  scope: string;
  key: string | null;
  content: string;
  importance: number;
  createdAt: Date;
}

/**
 * Retrieve persistent memories isolated to the authenticated user & organization.
 */
export async function recallMemories(params: {
  userId: string;
  organizationId?: string;
  conversationId?: string;
  projectId?: string;
  query: string;
  limit?: number;
}): Promise<RecalledMemory[]> {
  let orgId = params.organizationId;
  if (!orgId) {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { organizationId: true },
    });
    orgId = user?.organizationId ?? "default";
  }

  const hits = await searchMemoriesSemanticHybrid({
    userId: params.userId,
    organizationId: orgId,
    conversationId: params.conversationId,
    projectId: params.projectId,
    query: params.query,
    limit: params.limit ?? 6,
  });

  return hits.map((h) => ({
    id: h.id,
    scope: h.scope,
    key: h.key,
    content: h.content,
    importance: h.importance,
    createdAt: h.createdAt,
  }));
}

/**
 * Extract explicit durable facts/preferences or topic anchors from a user turn
 * and persist them respecting user MemoryPolicy and long-term approval gates.
 */
export async function recordTurnMemories(params: {
  userId: string;
  organizationId?: string;
  conversationId: string;
  projectId?: string;
  userMessage: string;
  assistantMessage: string;
}): Promise<void> {
  const userText = params.userMessage.trim();
  if (!userText) return;

  let orgId = params.organizationId;
  if (!orgId) {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { organizationId: true },
    });
    orgId = user?.organizationId ?? "default";
  }

  const policy = await getOrCreateMemoryPolicy(params.userId, orgId);
  if (!policy.memoryEnabled) return;

  const memoriesToSave: Array<{
    scope: "session" | "long_term" | "working";
    key: string;
    content: string;
    importance: number;
    isSuggested: boolean;
  }> = [];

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
      importance: 9,
      isSuggested: true,
    });
  } else if (userText.length >= 24) {
    memoriesToSave.push({
      scope: "working",
      key: "turn_topic",
      content: `User asked about: ${userText.slice(0, 220)}`,
      importance: 4,
      isSuggested: false,
    });
  }

  for (const mem of memoriesToSave) {
    await createMemoryEntry({
      userId: params.userId,
      organizationId: orgId,
      conversationId: mem.scope === "long_term" ? null : params.conversationId,
      projectId: params.projectId ?? null,
      scope: mem.scope,
      key: mem.key,
      content: mem.content,
      importance: mem.importance,
      isSuggested: mem.isSuggested,
      metadata: {
        source: "chat_turn",
        conversationId: params.conversationId,
      },
    }).catch(() => undefined);
  }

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
