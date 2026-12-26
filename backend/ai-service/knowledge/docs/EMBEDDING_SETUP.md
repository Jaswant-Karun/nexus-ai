# Local Embedding Setup

1. Install `sentence-transformers` (CPU PyTorch) if neural dense embeddings are desired.
2. Place local model files under `models/embeddings/all-MiniLM-L6-v2/` (384 dimensions).
3. Until installed, `LocalEmbeddingEngine` reports `EMBEDDING_MODEL_NOT_AVAILABLE` and retrieval uses BM25 lexical search + Milestone 4 `retrieval_ranker`.
