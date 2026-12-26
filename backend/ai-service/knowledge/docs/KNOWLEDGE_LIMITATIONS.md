# Knowledge Engine Known Limitations

1. **Local Embedding Weights Not Pre-Bundled:** `sentence-transformers` and `models/embeddings/` weights are not installed by default; lexical BM25 + ML reranking runs offline while dense vector search awaits local embedding installation.
2. **In-Memory Document Metadata Cache:** `LocalKnowledgeEngine` holds document/chunk metadata in memory alongside Qdrant vector points (persistent relational metadata is handled by `apps/web` Prisma `KnowledgeDocument`/`KnowledgeChunk`).
