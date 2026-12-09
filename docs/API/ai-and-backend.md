# Core Backend & AI Service Endpoints

## Next.js BFF Endpoints (`apps/web/app/api/*`)

| Route | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Probes PostgreSQL (`SELECT 1`), Core API, AI Service, and API Gateway + configured providers |
| `GET /api/agents` & `POST /api/agents` | Authenticated | Organization custom agents stored in PostgreSQL (`Prisma`) |
| `GET /api/agents/catalog` | Authenticated | Live catalog of 13 specialist Python agents from `ai-service:/api/v1/agents/list` |
| `* /api/ai/[...path]` | Authenticated (`ADMIN` for export/test) | Streaming/JSON proxy to `AI_SERVICE_URL` with rate limit & retry |
| `POST /api/orchestration/{plan\|execute\|report}` | Authenticated | Validates `problem` (10–4000 chars) and proxies to Core API orchestration council |
| `POST /api/knowledge/search` | Authenticated | Proxies tenant-scoped vector search to `ai-service:/api/v1/vector-search/search` |
| `POST /api/nexus-agent` & `POST /api/nexus-chat` | Authenticated | Streaming multi-model / Ollama inference endpoints |
| `GET/POST /api/nexus-agent/feedback` | Authenticated | Persistent thumbs up/down feedback on training samples |
| `GET /api/ai/usage` | Authenticated | Model/provider usage metrics |
| `GET/POST /api/workflows/n8n` | Authenticated | n8n health & execution dispatch |

## FastAPI Core Platform API (`backend/api`, `:8000`)

| Endpoint | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /v1/health`, `GET /v1/health/ready` | Public | Probes PostgreSQL, Redis, Qdrant, Ollama, and AI provider keys |
| `GET /v1/models`, `POST /v1/models/complete` | Public catalog / Bearer protected completion | Multi-provider LLM catalog & fallback router |
| `POST /v1/orchestration/{plan\|execute\|report}` | Bearer Auth Required | Multi-agent planning, council execution, and report synthesis |
| `POST /v1/documents/ingest`, `POST /v1/rag/search` | Bearer Auth Required | Document chunk ingestion and RAG retrieval |
| `GET/POST/DELETE /v1/memory*` | Bearer Auth Required | Short/long-term scoped memory operations |
| `GET/POST /v1/knowledge/*` | Bearer Auth Required | Knowledge graph entities, relationships, and search |
| `POST /v1/tokens` | Bearer Auth Required | Delegates to canonical `web-api:/api/tokens` |

## FastAPI AI Microservice (`backend/ai-service`, `:8001`)

- `GET /health` — Verifies provider configuration, Qdrant (`/readyz`), and Ollama (`/api/tags`), returning `"healthy"` or `"degraded"`.
- `GET /api/v1/agents/list`, `POST /api/v1/agents/run` — Lists and executes the 13 specialist Python agents under `agents/` with `503` graceful errors if providers are unavailable.
- `/api/v1/{inference,embeddings,vector-search,planner,reasoning,summarizer,explainability,report-generator,reranking,recommendation,workflow-generator,simulation,prompt-builder,nexus-agent}` — Domain AI capabilities.

## Flutter Mobile Configuration (`apps/mobile/lib/config/environment.dart`)

Configure environment and URLs cleanly at build time without hardcoded LAN/tunnel hosts:
```bash
flutter run \
  --dart-define=NEXUS_ENV=staging \
  --dart-define=NEXUS_WEB_URL=https://app.staging.nexus.example.com \
  --dart-define=NEXUS_GATEWAY_URL=https://api.staging.nexus.example.com
```
Runtime switching (`Development`, `Staging`, `Production`) and health probing are available under **Settings → Backend & Environment Settings**.
