import { getModel } from "@/lib/ai/config";
import type { ChatMessage } from "@/lib/ai/types";
import type { ChatAttachmentMeta } from "./chat-attachments";
import type { RecalledMemory } from "./chat-memory";
import type { SourceCitation } from "./chat-retrieval";

export interface TokenBudgetSummary {
  estimatedInputTokens: number;
  contextWindow: number;
  budgetLimit: number;
  historyIncludedCount: number;
  historyOmittedCount: number;
  attachmentTokens: number;
  memoryCount: number;
  citationCount: number;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function buildChatContext(params: {
  modelId: string;
  baseSystemPrompt?: string;
  conversationSummary?: string | null;
  historyMessages: Array<{ role: "user" | "assistant" | "system"; content: string }>;
  attachments: ChatAttachmentMeta[];
  memories: RecalledMemory[];
  citations: SourceCitation[];
  maxOutputTokens?: number;
}): {
  messages: ChatMessage[];
  systemContext: string;
  tokenBudget: TokenBudgetSummary;
} {
  const modelDef = params.modelId !== "auto" ? getModel(params.modelId) : undefined;
  const contextWindow = modelDef?.contextWindow ?? 128_000;
  const reservedOutput = Math.min(params.maxOutputTokens ?? 2048, 8192);
  // Keep working prompt budget practical (up to 28k input tokens or 70% of window)
  const budgetLimit = Math.max(
    2_048,
    Math.min(Math.floor(contextWindow * 0.7) - reservedOutput, 28_000),
  );

  const systemParts: string[] = [
    params.baseSystemPrompt?.trim() ||
      "You are NEXUS AI, a reliable, accurate multi-model intelligence assistant. Use clean GitHub-flavored markdown, code blocks with language tags, and concise structured explanations. When referencing attached files, workspace knowledge, or recalled memory below, cite the source title inline (for example [filename]). Never fabricate citations or claim tools/files you did not inspect.",
  ];

  if (params.memories.length > 0) {
    const memoryLines = params.memories
      .map((m, idx) => `${idx + 1}. (${m.scope}) ${m.content}`)
      .join("\n");
    systemParts.push(`Recalled User & Conversation Memory:\n${memoryLines}`);
  }

  let attachmentTokens = 0;
  if (params.attachments.length > 0) {
    const attSections = params.attachments.map((att, idx) => {
      attachmentTokens += att.tokenEstimate;
      return `--- Attachment ${idx + 1}: ${att.name} (${att.mimeType}, ${att.sizeBytes} bytes) ---\n${att.excerpt}`;
    });
    systemParts.push(`Attached Files Context:\n${attSections.join("\n\n")}`);
  }

  const externalCitations = params.citations.filter(
    (c) => c.sourceType === "knowledge" || c.sourceType === "vector",
  );
  if (externalCitations.length > 0) {
    const kbLines = externalCitations
      .map((c, idx) => `[Source ${idx + 1}: ${c.title}] ${c.snippet}`)
      .join("\n\n");
    systemParts.push(`Retrieved Knowledge Sources:\n${kbLines}`);
  }

  if (params.conversationSummary?.trim()) {
    systemParts.push(
      `Earlier Conversation Summary:\n${params.conversationSummary.trim()}`,
    );
  }

  const systemContext = systemParts.join("\n\n");
  let usedTokens = estimateTokens(systemContext);

  const validHistory = params.historyMessages.filter(
    (m) => (m.role === "user" || m.role === "assistant") && m.content.trim().length > 0,
  );

  // Always retain at least the newest message, plus as many recent turns as fit the budget
  const selectedReverse: ChatMessage[] = [];
  for (let i = validHistory.length - 1; i >= 0; i--) {
    const msg = validHistory[i];
    const msgTokens = estimateTokens(msg.content) + 6;
    if (selectedReverse.length === 0 || usedTokens + msgTokens <= budgetLimit) {
      selectedReverse.push({ role: msg.role, content: msg.content });
      usedTokens += msgTokens;
    } else {
      break;
    }
  }

  const includedHistory = selectedReverse.reverse();
  const omittedCount = validHistory.length - includedHistory.length;

  const finalMessages: ChatMessage[] = [
    { role: "system", content: systemContext },
    ...includedHistory,
  ];

  return {
    messages: finalMessages,
    systemContext,
    tokenBudget: {
      estimatedInputTokens: usedTokens,
      contextWindow,
      budgetLimit,
      historyIncludedCount: includedHistory.length,
      historyOmittedCount: omittedCount,
      attachmentTokens,
      memoryCount: params.memories.length,
      citationCount: params.citations.length,
    },
  };
}
