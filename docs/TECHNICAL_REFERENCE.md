# NEXUS AI — Complete Technical Reference

This document describes the **actual implemented state** of NEXUS AI across `apps/web`, `apps/mobile`, `backend/api`, `backend/ai-service`, `backend/gateway`, `agents/`, and `infrastructure/`.

---

## 1. Project Overview
NEXUS AI is an **Adaptive Multi-Agent Decision Intelligence Platform** designed to decompose complex problems, synthesize task-specific workflow DAGs, orchestrate specialized AI agents, ground outputs in persistent RAG + Knowledge Graph + Memory stores, enforce Critic/Validator quality control, and export auditable reports.

## 2. Problem Statement
Standard LLM wrappers fail in production due to:
1. Single-provider lock-in and unhandled rate-limit/quota failures.
2. Unstructured single-prompt responses without multi-step decomposition or verification.
3. Missing persistence, tenant isolation, and execution auditability.
4. Disconnected mobile vs. web experiences.

## 3. Solution Description
NEXUS AI combines:
- A **Next.js 15 App Router** web platform and BFF (`apps/web`).
- A **Flutter** mobile/web client (`apps/mobile`) connected to the same `/api/*` backend.
- **FastAPI** orchestration (`backend/api`) and specialist agent (`backend/ai-service`) services.
- **PostgreSQL 16 (Prisma 7)**, **Redis 7**, and **Qdrant** for durable state, caching, locking, and vector retrieval.

## 4. System Architecture
See [ARCHITECTURE.md](../ARCHITECTURE.md) for Mermaid diagrams covering the overall platform, AWSE pipeline, multi-agent collaboration, RAG, workflow engine, and hybrid cloud/on-device inference.

## 5. AWSE Technical Explanation (`backend/api/services/orchestration_service.py`)
The **Adaptive Workflow Synthesis Engine (AWSE)** processes a problem through:
1. **Problem Understanding:** Extracts objective, constraints, expected outcomes, and missing information.
2. **Domain & Complexity Classification:** Categorizes the domain and complexity (`low`, `medium`, `high`).
3. **Dynamic Agent & Tool Selection:** Chooses required agents from the 14-agent fleet.
4. **DAG Synthesis:** Generates parallel and sequential `WorkflowNode` stages.
5. **Execution & Quality Control:** Executes real agents, gathers RAG/research evidence, runs Critic & Validator checks (bounded revision loops), and builds `ExplainabilityMetadata` + `SolutionReport`.

## 6. Multi-Agent Architecture & Agent Responsibilities (`agents/`)
NEXUS AI includes **14 agent modules** under `agents/` and `backend/ai-service`:
1. `analytics-agent`: KPI, anomaly, and quantitative data analysis.
2. `code-agent`: Code generation, refactoring, and review.
3. `critic-agent`: Detects unsupported claims, contradictions, missing requirements, and weak evidence.
4. `knowledge-agent`: RAG-grounded synthesis over indexed workspace documents.
5. `memory-agent`: Episodic and long-term memory recall.
6. `nexus-agent`: Local/hybrid conversational assistant.
7. `planner-agent`: Goal decomposition and dependency planning.
8. `reasoning-agent`: Structured trade-off and multi-step analysis.
9. `recommendation-agent`: Alternative comparison with explicit criteria and uncertainty.
10. `report-agent`: Executive report synthesis.
11. `research-agent`: Source-grounded external research synthesis.
12. `search-agent`: Query normalization and source deduplication.
13. `summarizer-agent`: Concise extractive/abstractive distillation.
14. `validator-agent`: Schema, citation, numerical, and completeness verification.

## 7. Workflow Execution Engine (`apps/web/lib/workflow-engine.ts`)
- **Durable State:** Persists `WorkflowExecution`, `WorkflowNodeExecution`, and `WorkflowExecutionLog` in PostgreSQL.
- **DAG Validation:** Rejects cycles and invalid schemas (`apps/web/lib/workflow-schemas.ts`).
- **Concurrency & Retries:** Bounded `maxConcurrency` (`1..8`) per wave, node-level timeouts, and capped exponential backoff (`<= 30s`) with jitter.
- **Lifecycle Controls:** Supports `Idempotency-Key` deduplication, Redis locking, manual `pause`/`resume`, `cancel`, `retry`, human `PAUSED_APPROVAL` gates, `recoverInterruptedWorkflowExecutions()`, and `cleanupAbandonedWorkflowExecutions()`.

## 8. Database Architecture (`apps/web/prisma/schema.prisma`)
- **Canonical Schema:** `apps/web/prisma/schema.prisma` (`48` models) with `0001_init/migration.sql` (`48` tables).
- **Legacy Note:** `packages/database/prisma/schema.prisma` is an older storage-only schema retained only for shared storage-type exports (`packages/database/index.ts`).
- **Backup & Restore:** `scripts/backup.sh` / `scripts/backup.ps1` (`pg_dump --format=custom` + SHA-256 + optional Qdrant `/snapshots`) and `scripts/restore.sh` / `scripts/restore.ps1` (`CONFIRM_RESTORE=YES` + checksum check).

## 9. RAG Pipeline (`apps/web/lib/document-pipeline.ts`)
Supports PDF (with OCR fallback when `tesseract` is installed), DOCX, TXT, MD, CSV, and JSON. Uploads validate type/size, store metadata in `StorageFile` / `KnowledgeDocument`, chunk and embed via the unified embedding provider, upsert vectors to Qdrant, and support hybrid retrieval + cited Q&A (`/api/knowledge/qa`).

## 10. Knowledge Graph (`apps/web/lib/knowledge-graph-service.ts`)
PostgreSQL-backed `KnowledgeEntity` and `KnowledgeRelationship` models with organization isolation, duplicate entity handling, neighbor traversal, and live database-computed graph statistics (`/api/knowledge-graph/stats`).

## 11. Memory Architecture (`apps/web/lib/memory-service.ts`)
Supports conversation, project, working, and user-approved long-term memories (`ConversationMemory` + `MemoryPolicy`), importance scoring, expiration pruning, and Qdrant + PostgreSQL hybrid search.

## 12. AI Model Provider Integration (`apps/web/lib/ai/`)
Unified provider abstraction supporting **Google Gemini**, **OpenAI**, **Anthropic**, **xAI**, **DeepSeek**, and **Ollama**, with primary/fallback priority, health probing (`/api/models` with `15s` cache), token/cost tracking (`AiUsageEvent`), and normalized errors.

## 13. API Documentation
See [API_REFERENCE.md](../API_REFERENCE.md).

## 14. Authentication & Security
- Bcrypt password hashing, HTTP-only JWT cookies, single-use rotating `nx_rt_` refresh tokens (`UserSession`), SHA-256 hashed `nx_live_*` API tokens with scopes (`ApiToken`).
- Rate-limited 2FA OTP, email verification, single-use password reset (`VerificationToken`), RBAC (`ADMIN`, `MEMBER`, `GUEST`, `SYSTEM`), SSRF protection (`apps/web/lib/url-security.ts`), security headers, and `SecurityAuditLog`.

## 15. Web Application (`apps/web`)
Next.js 15 App Router with `ModuleLayout`, `AppNavbar`, `AppSidebar`, `next/dynamic` lazy-loaded charts, global `:focus-visible` outlines, skip-to-content link, `prefers-reduced-motion` support, and consolidated `/admin/*` governance (`apps/admin` legacy traffic returns redirect / `410`).

## 16. Flutter Mobile Application (`apps/mobile`)
- **Setup:** `cd apps/mobile && flutter pub get`
- **Environment Config (`apps/mobile/lib/config/api_config.dart`):**
  - Android emulator defaults to `http://10.0.2.2:3000`; Web/desktop defaults to `http://localhost:3000`.
  - Override at build time with `--dart-define=NEXUS_ENV=staging|production --dart-define=NEXUS_PRODUCTION_URL=https://...` or in-app via **Settings → Server Connection**.
- **Run & Build:**
  - Debug: `flutter run -d chrome` or `flutter run`
  - Android APK/AppBundle: `flutter build apk --release` / `flutter build appbundle --release`
  - Web: `flutter build web --release`
- **Offline Honesty:** Only `LocalMlEngine` deterministic reference templates and on-device PII scrubbing run offline; cloud chat, AWSE, projects, and reports require network connectivity.

## 17. Deployment & Environment Variable Reference
See `docker-compose.yml`, `Dockerfile`, `render.yaml`, `vercel.json`, and `.env.example`.
- Ensure all AI/Search/Mail keys are placed in **root `.env`** when running `docker compose` (not only `apps/web/.env.local`).
- In production, set `JWT_SECRET` (32+ chars), `AUTH_COOKIE_SECURE=true`, `PG_SSL=true`, `CORS_ALLOWED_ORIGINS` (HTTPS origins, no wildcard `*`), and `DISABLE_BG_JOB_WORKER=1` when running a dedicated worker.

## 18. Testing Documentation
- **Web TypeScript:** `pnpm --filter @nexus-ai/web typecheck`
- **Web/Integration Unit Tests:** `pnpm --filter @nexus-ai/web exec tsx --test --test-concurrency=1 ../../tests/unit/*.test.ts`
- **Python API/AWSE Tests:** `pnpm test:python`
- **Flutter Analysis & Tests:** `cd apps/mobile && flutter analyze && flutter test`

## 19. Troubleshooting Guide
- **Flutter Web `"Network error while creating account"`:** Ensure `nexus-web` is rebuilt (`docker compose up -d --build web`) so dynamic localhost CORS (`isTrustedOrigin`) is active.
- **Dashboard `P2021` missing table in Docker:** Ensure `nexus-web` points to `nexus-postgres` and run `docker exec nexus-web pnpm --filter @nexus-ai/web exec prisma db push --schema=prisma/schema.prisma`.
- **Host vs. Docker Port `5432` conflict:** Stop native Windows PostgreSQL if using Docker `nexus-postgres` on `localhost:5432`.
- **`503 SERVICE_UNAVAILABLE` on `/problem-understanding` or `/agents`:** Start `nexus-backend` (`8000`) and `nexus-ai-service` (`8001`).

## 20. Limitations & Future Scope
- Remaining UI-only settings subpages (`settings/ai`, `settings/general`, `settings/storage`, `profile/preferences`, `agents/settings`, `organization/settings`) do not yet persist to a `User.preferences` column in Prisma.
- Legacy unused starter folders (`apps/admin`, `apps/landing`, `apps/landing-page`, `apps/docs-site`, `apps/storybook`) remain in the workspace for cleanup.
- Email/search/push require external provider credentials (`SMTP_*`/`RESEND_API_KEY`, `TAVILY_API_KEY`, `FCM_SERVER_KEY`).

## 21. Verified Snapdragon Integration (`apps/mobile/lib/core/snapdragon_ai_service.dart`)
- Implements on-device PII scrubbing, CPU benchmarking, and hybrid cloud/edge routing (`SnapdragonLabScreen`).
- **Hardware Honesty:** Hexagon NPU acceleration is only reported when verified QNN runtime libraries and compiled artifacts are present on-device; on standard hosts/emulators, it reports CPU fallback honestly without fabricating NPU metrics.
