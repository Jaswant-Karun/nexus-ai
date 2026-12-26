# Offline Capabilities

- **Works Offline:** Auth, Projects, Reports/PDF, 7 Trained Task Models, Internal Agent Bus, AWSE Planning & Coordination, Document Ingestion (PDF/DOCX/TXT/MD/JSON/CSV), BM25 + ML-Reranked RAG, Local Memory, Knowledge Graph, Qdrant Vector Search (when local embeddings are installed).
- **Requires Optional Installation / Network:** Neural GGUF generation (`llama-cpp-python` + `.gguf` in `models/llm/`), Neural dense embeddings (`sentence-transformers` + `models/embeddings/`), Live web search, External SMTP/Resend email delivery.
