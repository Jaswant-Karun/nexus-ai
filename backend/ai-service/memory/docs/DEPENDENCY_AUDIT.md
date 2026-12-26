# API Dependency Audit (Milestone 8)

| Category | Feature | Status |
| :--- | :--- | :--- |
| External AI Inference (Gemini, OpenAI, Anthropic, Grok, DeepSeek, Ollama) | LLM Chat / Agents / Planning | **Removed** (replaced by `local_engine` + Milestone 4 trained models) |
| External Embeddings / Reranking (OpenAI, Cohere) | RAG Indexing & Reranking | **Removed** (replaced by BM25 + Milestone 4 `retrieval_ranker` + optional local embeddings) |
| External Web Search (Tavily, Serper, Brave) | Live Internet Research | **Optional / Disabled Offline** (`unavailable_offline`) |
| Email & Notifications (SMTP / Resend / FCM) | Password Reset / Alerts | **Optional** (in-app DB notifications work offline; SMTP/Resend only when configured) |
| Infrastructure (PostgreSQL, Redis, Qdrant) | Persistence, Cache, Vectors | **Local Docker / Host** (works offline) |
