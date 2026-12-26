# NEXUS Knowledge Architecture

Self-contained Local RAG and Knowledge Engine (`backend/ai-service/knowledge/`):
- **Ingestion (`ingestion.py`):** Validates size/MIME/extension, prevents path traversal, extracts PDF (`pypdf`), DOCX (`python-docx`), TXT, MD, JSON, CSV, and deduplicates via SHA-256.
- **Chunking (`chunker.py`):** Structure/sentence-aware, paragraph, overlap, and fixed-size chunking preserving `page_number` and `section_heading`.
- **Embeddings (`embedder.py`):** CPU local embedding abstraction (`all-MiniLM-L6-v2`, 384d); reports `EMBEDDING_MODEL_NOT_AVAILABLE` when local weights/runtime are absent.
- **Vector Index (`qdrant_index.py`):** Organization-isolated Qdrant REST client.
- **Hybrid Retrieval (`retrieval.py`):** Combines dense Qdrant vectors (when ready) + BM25 lexical scoring + Milestone 4 `retrieval_ranker` ML reranker.
- **Citations (`context_builder.py`):** Source-grounded `GroundedAnswer` distinguishing supported facts, inferences, missing info, and insufficient evidence.
