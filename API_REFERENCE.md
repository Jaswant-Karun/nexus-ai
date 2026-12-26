# NEXUS AI — API Reference

All private endpoints require authentication via `Authorization: Bearer <jwt_or_nx_live_token>`, `x-api-key`, or the HTTP-only `nexus_token` cookie. Admin endpoints require `ADMIN` or `SYSTEM` role.

---

## 1. Next.js BFF API (`apps/web`, default `:3000`)

### Authentication & Security
- `POST /api/auth/register` — Register user + organization, hash password (`bcrypt`), create session & verification token.
- `POST /api/auth/login` — Authenticate credentials (supports 2FA challenge).
- `POST /api/auth/refresh` — Rotate single-use `nx_rt_` refresh token.
- `POST /api/auth/logout` / `POST /api/auth/clear` — Revoke session & clear cookies.
- `GET / POST /api/auth/verify-email` — Verify email token or resend verification email (`503` if mail unconfigured).
- `POST /api/auth/forgot-password` / `POST /api/auth/reset-password` — Single-use expiring password reset.
- `POST /api/auth/otp/request` / `POST /api/auth/otp/verify` — Rate-limited expiring 2FA OTP.
- `GET /api/auth/me` — Current authenticated user profile.
- `GET / POST / DELETE /api/tokens` — Manage SHA-256 hashed scoped API tokens (`nx_live_*`).
- `GET / POST /api/org/invitations` & `POST /api/org/invitations/accept` — Organization invitations.

### AI Chat, Models & Conversations
- `GET /api/models` — Centralized model catalog & verified provider availability (`15s` TTL cache).
- `POST /api/chat` — Multi-model chat with streaming/fallback & usage tracking.
- `POST / GET /api/nexus-agent` — Local Ollama / ML engine SSE chat (`POST /api/nexus-agent/feedback`, admin-only `export-training-data` & `test`).
- `GET / POST /api/conversations` — List/search/create conversations.
- `GET / PATCH / DELETE /api/conversations/[id]` — Fetch, rename, archive, or delete conversation.
- `GET / POST /api/conversations/[id]/messages` — Message history & send message.
- `GET /api/conversations/[id]/export` — Export conversation (`md` / `json`).
- `POST /api/conversations/[id]/messages/[messageId]/feedback` — Message feedback.
- `POST /api/chat/attachments` — Upload chat attachments.

### AWSE Orchestration & Agents (Proxied to `CORE_API_URL` / `AI_SERVICE_URL`)
- `POST /api/orchestration/plan` — Problem understanding, domain/complexity classification, DAG synthesis.
- `POST /api/orchestration/execute` — Execute AWSE multi-agent council.
- `POST /api/orchestration/report` — Generate structured AWSE solution report.
- `GET /api/orchestration/executions` & `GET /api/orchestration/executions/[id]` — Execution history & detail.
- `POST /api/orchestration/executions/[id]/cancel` | `/retry` — Execution control.
- `GET /api/agents/catalog` — Live Python specialist agent registry.
- `POST /api/agents/run` — Execute specialist agent.
- `GET /api/agents/executions` & `GET /api/agents/logs` — Execution history & logs.
- `GET / POST /api/agents` & `GET / PATCH / DELETE /api/agents/[id]` — Organization custom agents CRUD.
- `ALL /api/ai/[...path]` — Authenticated BFF proxy to `AI_SERVICE_URL`.

### Workflows (Server-Side DAG Engine)
- `GET / POST /api/workflows` — List & create versioned workflows.
- `GET / PATCH / DELETE /api/workflows/[id]` — Manage workflow.
- `POST /api/workflows/[id]/execute` — Execute DAG (supports `Idempotency-Key` header & `preventDuplicateActive`).
- `POST /api/workflows/validate` — Validate DAG cycles & schemas.
- `GET /api/workflows/executions` & `GET /api/workflows/executions/[execId]` — Execution list & detail.
- `POST /api/workflows/executions/[execId]/pause` | `/resume` | `/cancel` | `/retry` | `/approve` — Lifecycle controls.
- `GET / POST /api/workflows/schedules` & `DELETE / PATCH /api/workflows/schedules/[scheduleId]` — Cron schedules.
- `GET /api/workflows/health` — Worker & queue health metrics.
- `GET /api/workflows/analytics` — Workflow execution metrics.

### Projects, Reports, Knowledge, Memory & Search
- `GET / POST /api/projects` & `GET / PATCH / DELETE /api/projects/[id]` — Projects CRUD.
- `POST /api/projects/[id]/link` — Link conversations, documents, workflows, or AWSE executions to a project.
- `GET / POST /api/projects/[id]/tasks` & `PATCH / DELETE /api/projects/[id]/tasks/[taskId]` — Project tasks.
- `GET / POST /api/projects/[id]/members` & `GET /api/projects/[id]/activity` — Membership & activity timeline.
- `GET / POST /api/reports` & `GET / PATCH / DELETE /api/reports/[id]` — Reports CRUD.
- `GET /api/reports/[id]/export?format=pdf|md` — Binary PDF & Markdown export.
- `POST /api/reports/[id]/share` & `GET /api/reports/shared/[token]` — Access-controlled report sharing.
- `GET / POST /api/knowledge`, `DELETE / POST /api/knowledge/[id]/retry`, `GET /api/knowledge/search`, `POST /api/knowledge/qa` — RAG ingestion, search, & cited QA.
- `GET / POST / DELETE /api/storage/files`, `/api/storage/folders`, `/api/storage/upload` — File storage.
- `GET / POST / DELETE /api/memory`, `GET / PUT /api/memory/policy`, `POST /api/memory/search` — Persistent memory.
- `GET / POST /api/knowledge-graph/entities`, `/relationships`, `/stats`, `GET /api/knowledge-graph/entities/[id]/neighbors` — Knowledge graph.
- `POST /api/search`, `POST /api/research`, `GET /api/search/history`, `GET / POST /api/search/saved` — Unified search & grounded research.

### Analytics, Notifications, Health & Admin
- `GET /api/dashboard/stats` & `GET /api/analytics?range=24h|7d|30d|90d|all&format=json|csv` — 15 persistent KPIs.
- `GET / PATCH /api/notifications`, `GET / PUT /api/notifications/preferences`, `POST /api/notifications/push-token`, `GET /api/notifications/stream` (SSE).
- `GET /api/health?probe=live` — Liveness & dependency probes (PostgreSQL, Redis, Qdrant, Core API, AI Service, Gateway).
- `GET /api/metrics` — Token-protected Prometheus metrics (`METRICS_SCRAPE_TOKEN`).
- `GET / POST / PATCH / DELETE /api/admin/*` — Users, organizations, models, prompts, features, workflows, logs, security, billing, system health (`ADMIN`/`SYSTEM` only).

---

## 2. Python FastAPI Services
- **Core Platform API (`backend/api :8000`):** `/health`, `/v1/orchestration/plan`, `/v1/orchestration/execute`, `/v1/orchestration/report`, `/v1/orchestration/executions/*`, `/v1/models`.
- **AI Service (`backend/ai-service :8001`):** `/health`, `/api/v1/agents/list`, `/api/v1/agents/run`, `/api/v1/agents/executions`, `/api/v1/agents/logs`, `/api/v1/nexus-agent/*`, `/api/v1/rag/*`.
- **Edge Gateway (`backend/gateway :8080`):** `/health`, rate-limited reverse proxy to `CORE_API_URL`, `AI_SERVICE_URL`, and `WEB_API_URL`.
