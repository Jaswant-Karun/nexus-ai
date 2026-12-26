# Retrieval Strategy

- **When Local Embeddings Are Ready:** Dense Qdrant cosine similarity (`0.55`) + BM25 lexical (`0.45`), fused with Milestone 4 `retrieval_ranker` (`0.35`).
- **When `EMBEDDING_MODEL_NOT_AVAILABLE`:** BM25 lexical + Milestone 4 `retrieval_ranker`, with `lexical_fallback_used: true` explicitly reported.
