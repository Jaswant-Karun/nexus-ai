# RAG Pipeline

Upload → Validate & Checksum → Extract Segments (pages/headings) → Chunk → Local Embed (if `READY`) & Qdrant Upsert → Hybrid Search (Dense + BM25 + ML Reranker) → Grounded Context & Citations.
