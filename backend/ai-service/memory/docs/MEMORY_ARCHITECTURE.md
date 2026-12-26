# NEXUS Memory Architecture

Layered local memory (`backend/ai-service/memory/`):
- **Scopes:** `working` (4h TTL), `conversation`, `project`, `workflow`, `agent`, `long_term`.
- **Source of Truth:** PostgreSQL (`ConversationMemory`, `MemoryPolicy` in Prisma schema) with in-memory test fallback.
- **Vector Indexing:** Qdrant `nexus_memory` collection when Milestone 7 `LocalEmbeddingEngine` is ready; BM25 lexical search otherwise.
- **Confidence Rules:** `user_verified=0.95`, `system_confirmed=0.85`, `workflow=0.80`, `unverified_assumption=0.55`.
