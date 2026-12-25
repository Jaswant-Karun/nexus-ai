import type { ChatAttachmentMeta } from "./chat-attachments";
import type { RecalledMemory } from "./chat-memory";
import { searchKnowledgeDocuments } from "@/lib/document-pipeline";

export interface SourceCitation {
  id: string;
  sourceType: "attachment" | "knowledge" | "memory" | "vector";
  title: string;
  snippet: string;
  score?: number;
  url?: string;
}

/**
 * Retrieve relevant knowledge & format source citations strictly scoped by user/organization.
 */
export async function gatherSourceCitations(params: {
  query: string;
  organizationId: string;
  userId?: string;
  attachments: ChatAttachmentMeta[];
  memories: RecalledMemory[];
  enableKnowledgeSearch?: boolean;
}): Promise<SourceCitation[]> {
  const citations: SourceCitation[] = [];

  for (const att of params.attachments) {
    citations.push({
      id: att.id,
      sourceType: "attachment",
      title: att.name,
      snippet: att.excerpt.slice(0, 260),
      url: att.storageUrl,
    });
  }

  for (const mem of params.memories.slice(0, 3)) {
    citations.push({
      id: mem.id,
      sourceType: "memory",
      title: mem.scope === "long_term" ? "Long-Term Memory" : "Conversation Memory",
      snippet: mem.content.slice(0, 240),
    });
  }

  if (params.enableKnowledgeSearch !== false) {
    const existingAttIds = new Set(params.attachments.map((a) => a.id));
    try {
      const search = await searchKnowledgeDocuments({
        query: params.query,
        organizationId: params.organizationId,
        userId: params.userId,
        operation: "chat_retrieval",
        mode: "hybrid",
        topK: 4,
        minScore: 0.18,
        rerank: true,
      });
      for (const hit of search.hits) {
        if (hit.storageFileId && existingAttIds.has(hit.storageFileId)) continue;
        citations.push({
          id: hit.chunkId,
          sourceType: hit.semanticScore > 0 ? "vector" : "knowledge",
          title: `${hit.title} (chunk #${hit.chunkIndex})`,
          snippet: hit.text.slice(0, 280),
          score: Number(hit.score.toFixed(3)),
          url: hit.sourceUrl ?? undefined,
        });
      }
    } catch (err) {
      console.warn("[chat-retrieval] Unified knowledge search skipped:", err);
    }
  }

  return citations;
}
