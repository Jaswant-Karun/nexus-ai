import { prisma } from "@/lib/prisma";
import type { ChatAttachmentMeta } from "./chat-attachments";
import type { RecalledMemory } from "./chat-memory";

export interface SourceCitation {
  id: string;
  sourceType: "attachment" | "knowledge" | "memory" | "vector";
  title: string;
  snippet: string;
  score?: number;
  url?: string;
}

function extractTerms(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3),
    ),
  ).slice(0, 8);
}

/**
 * Retrieve relevant knowledge & format source citations strictly scoped by user/organization.
 */
export async function gatherSourceCitations(params: {
  query: string;
  organizationId: string;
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
    const terms = extractTerms(params.query);
    if (terms.length > 0) {
      // 1. Check PostgreSQL KnowledgeDocuments & StorageFiles with extracted text in org
      try {
        const docs = await prisma.storageFile.findMany({
          where: {
            organizationId: params.organizationId,
            isTrashed: false,
            aiExtractedText: { not: null },
            OR: terms.map((term) => ({
              aiExtractedText: { contains: term, mode: "insensitive" as const },
            })),
          },
          take: 4,
          orderBy: { createdAt: "desc" },
          select: { id: true, name: true, aiExtractedText: true, storageUrl: true },
        });
        const existingAttIds = new Set(params.attachments.map((a) => a.id));
        for (const d of docs) {
          if (existingAttIds.has(d.id)) continue;
          citations.push({
            id: d.id,
            sourceType: "knowledge",
            title: d.name,
            snippet: (d.aiExtractedText ?? "").slice(0, 280),
            url: d.storageUrl,
          });
        }
      } catch (err) {
        console.warn("[chat-retrieval] Storage knowledge query skipped:", err);
      }

      // 2. Non-blocking probe to Qdrant vector search via AI service if available
      const aiUrl = process.env.AI_SERVICE_URL?.trim();
      if (aiUrl) {
        try {
          const res = await fetch(`${aiUrl.replace(/\/$/, "")}/api/v1/vector-search/search`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              collection: `nexus_docs_${params.organizationId}`,
              query: params.query,
              top_k: 3,
              filters: { organizationId: params.organizationId },
            }),
            signal: AbortSignal.timeout(2000),
          });
          if (res.ok) {
            const payload = (await res.json()) as {
              results?: Array<{ id?: string; score?: number; text?: string; metadata?: Record<string, unknown> }>;
            };
            for (const hit of payload.results ?? []) {
              if (!hit.text) continue;
              citations.push({
                id: String(hit.id ?? `vec_${citations.length + 1}`),
                sourceType: "vector",
                title: String(hit.metadata?.title ?? hit.metadata?.filename ?? "Knowledge Base Match"),
                snippet: hit.text.slice(0, 280),
                score: typeof hit.score === "number" ? Number(hit.score.toFixed(3)) : undefined,
              });
            }
          }
        } catch {
          // Vector service optional when offline
        }
      }
    }
  }

  return citations;
}
