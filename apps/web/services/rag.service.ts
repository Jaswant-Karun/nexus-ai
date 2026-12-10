export interface RetrievalResult {
  chunk_id: string;
  document_id: string;
  text: string;
  source: string;
  relevance: number;
  chunk_index?: number;
  semantic_score?: number;
  lexical_score?: number;
  rerank_score?: number;
}

export async function searchIndexedKnowledge(
  query: string,
  limit = 5,
  options?: { mode?: "hybrid" | "semantic" | "keyword"; rerank?: boolean },
): Promise<RetrievalResult[]> {
  const response = await fetch("/api/knowledge/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({
      query,
      topK: limit,
      mode: options?.mode ?? "hybrid",
      rerank: options?.rerank ?? true,
    }),
  });

  if (!response.ok) {
    throw new Error("Indexed knowledge search failed.");
  }

  const payload = (await response.json()) as {
    hits?: Array<{
      chunkId: string;
      documentId: string;
      text: string;
      title: string;
      score: number;
      chunkIndex?: number;
      semanticScore?: number;
      lexicalScore?: number;
      rerankScore?: number;
    }>;
  };
  return (payload.hits ?? []).map((h) => ({
    chunk_id: h.chunkId,
    document_id: h.documentId,
    text: h.text,
    source: h.title,
    relevance: h.score,
    chunk_index: h.chunkIndex,
    semantic_score: h.semanticScore,
    lexical_score: h.lexicalScore,
    rerank_score: h.rerankScore,
  }));
}