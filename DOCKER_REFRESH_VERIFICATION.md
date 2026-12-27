# NEXUS AI — Docker Refresh & Deployment Synchronization Verification Report

**Date:** 2026-12-27  
**Repository:** `c:\Users\jaswant karun\nexus-ai`  
**Docker Environment:** Docker Desktop `4.102.0` / Engine `29.10.1` (`desktop-linux`, WSL2)  
**Scope:** Synchronize Milestone 10 + CI-fix source code, dependencies, and configurations with running Docker containers without modifying application architecture, downloading models again, or removing persistent volumes.

---

## 1. Executive Summary

| Area | Status | Summary |
| :--- | :--- | :--- |
| **Docker Images & Containers** | **PASS** | All 9 Compose services running; 8 healthcheck-enabled containers report `healthy` (`worker` and `n8n` running normally). |
| **Persistent Volumes & Models** | **PASS** | Zero data volumes touched; all 3 neural weights (`Qwen2.5-1.5B`, `Qwen2.5-0.5B`, `all-MiniLM-L6-v2` ONNX) & 7 ML classifiers intact. |
| **Infrastructure & HTTP Probes** | **PASS** | All probed HTTP health/discovery endpoints across `ai-service`, `backend`, `gateway`, `web`, and `qdrant` return `200 OK`. |
| **Local Intelligence inside `nexus-ai-service`** | **PASS** | Real GGUF discovery, CPU loading, inference, 384-dim ONNX embeddings, Qdrant hybrid RAG + citation, AWSE planning, and Planner JSON execution verified inside container. |
| **Web UI & Responsive Layout** | **PASS** | Headless Chrome CDP verified `/intelligence-center`, `/intelligence-center/communication`, `/intelligence-center/dependencies`, and `/problem-understanding` across `320px–1440px` with `0` console errors and `0` horizontal overflow. |
| **Cross-Container Web → `nexus-backend` AWSE Execution & Card Label Sync** | **PARTIAL** | See Sections 11 & 13: two non-Docker-sync cross-service integration gaps observed during live UI testing (documented honestly below without altering application architecture). |

---

## 2. Phase 1 — Docker Environment Audit

- **Compose Configuration (`docker-compose.yml`):** Validated cleanly with `docker compose config --quiet` (exit code `0`).
- **Services Defined (9):**
  - Data / Infrastructure (upstream images): `postgres` (`postgres:16-alpine`, `5432`), `redis` (`redis:7-alpine`, `6379`), `qdrant` (`qdrant/qdrant:v1.13.6`, `6333-6334`), `n8n` (`n8nio/n8n:latest`, `5678`).
  - Application Builds: `ai-service` (`backend/ai-service/Dockerfile`, `8001`), `backend` (`backend/api/Dockerfile`, `8000`), `gateway` (`backend/gateway/Dockerfile`, `8080`), `web` (`Dockerfile`, `3000`), `worker` (`Dockerfile`, internal).
- **Source Mounting & Hot Reload:**
  - Application source code (`apps/web`, `backend/api`, `backend/ai-service`, `backend/gateway`, `agents`) is **copied into images at build time**, not bind-mounted (no hot reload). Image rebuilds were therefore required to pick up Milestone 10 and CI updates.
  - Only `./models:/app/models:rw` is bind-mounted into `nexus-ai-service`.
- **Resource & Engine Configuration (`ai-service`):**
  - `NEXUS_LOCAL_MAX_MEMORY_MB=4096`
  - `NEXUS_LOCAL_MAX_CONTEXT=2048`
  - `NEXUS_LOCAL_MAX_CONCURRENT_REQUESTS=1`
  - `NEXUS_LOCAL_INFERENCE_THREADS=4`
  - `NEXUS_LOCAL_MODELS_DIR=/app/models`
  - `QDRANT_URL=http://qdrant:6333`

---

## 3. Phase 2 — Change Impact Analysis

1. **`ai-service` (`nexus-ai-service`):** Pre-refresh container lacked `llama_cpp`, `onnxruntime`, `tokenizers`, and Milestone 10 updates in `local_engine/runtime.py`, `local_engine/inference.py`, `knowledge/embedder.py`, `knowledge/context_builder.py`, `knowledge/engine.py`, `agents/task_queue.py`, `agents/communication/coordinator.py`, and `agents/planner-agent/agent.py`.
2. **`web` & `worker` (`nexus-web`, `nexus-worker`):** Needed rebuild to include updated `apps/web/lib/ai/{config.ts,nexus.ts,providers/nexus-local.ts}` and Milestone 9/10 Web UI updates (`221` Next.js routes built cleanly).
3. **`backend` (`nexus-backend`):** Audit of image creation time (`2026-12-26T11:40:33Z`) vs. commit `f229932` (`2026-12-26T12:02:31Z`) revealed `nexus-backend` still held the stale `351`-line `model_router.py` referencing `OPENAI_API_KEY` instead of the current `81`-line local-first `model_router.py` and `health_service.py`.
4. **`gateway` (`nexus-gateway`):** Required rebuild after resolving the mutual health-check loop between `gateway /health` and `web /api/health` discovered during Phase 5/7 live probing.

---

## 4. Phase 3 & 4 — Rebuild, Restart & Runtime Compatibility Fixes Discovered

No destructive Compose commands (`down -v`, `volume prune`, etc.) were executed. During live verification inside rebuilt containers, five genuine runtime/packaging defects were uncovered and resolved minimally:

1. **`llama-cpp-python==0.3.2` `musllinux` wheel mismatch on Debian `glibc` (`backend/ai-service/Dockerfile`):**
   - *Symptom:* `eng.load_model('auto')` failed with `OSError: libc.musl-x86_64.so.1: cannot open shared object file` because the prebuilt wheel from `abetlen.github.io/llama-cpp-python/whl/cpu` linked against musl instead of Debian `glibc 2.41`.
   - *Fix:* Compiled `llama-cpp-python==0.3.2` from source (`CMAKE_ARGS="-DGGML_NATIVE=OFF" pip install --no-cache-dir --no-binary llama-cpp-python -r ./backend/ai-service/requirements.txt`) with `build-essential`, `cmake`, and runtime `libgomp1`, then purged build tools. Verified via `ldd libllama.so` (clean linkage to `libc.so.6` and `libgomp.so.1`).
2. **`tokenizers 1.0.1` API compatibility (`backend/ai-service/knowledge/embedder.py`):**
   - *Symptom:* Container installed `tokenizers==1.0.1` (satisfying `>=0.20.0`), where `Tokenizer.enable_truncation()` was replaced by `.truncation` / `.padding` + `.compile()`.
   - *Fix:* Added backward-compatible branch in `_ensure_onnx_loaded()` supporting both `enable_truncation`/`enable_padding` (`<1.0`) and `Truncation`/`Padding` + `tokenizer.compile()` (`>=1.0`).
3. **Mutual `web <-> gateway` `/health` amplification loop (`backend/gateway/main.py`, `apps/web/app/api/health/route.ts`):**
   - *Symptom:* `gateway /health` probed `web /api/health`, while `web /api/health` probed `gateway /health`, triggering an exponential feedback loop on Docker healthchecks that flooded `ai-service:8001` (`3,700+ CLOSE_WAIT` sockets and full `2,048` listen backlog).
   - *Fix:* Updated `gateway /health` to probe `${web_api_url}/api/health?probe=live` and added fast `?probe=live` handling to `gateway /health`, while `web /api/health` now probes `${urls.gateway}/health?probe=live`. Post-fix `/proc/net/tcp` in `ai-service` stabilized at `7–28` lines.
4. **Blocking I/O inside `async def health()` (`backend/ai-service/main.py`):**
   - *Fix:* Moved synchronous `urllib.request` Qdrant probe and `redis.ping()` off the asyncio event loop via `asyncio.gather(asyncio.to_thread(...))`.
5. **Missing `psutil` dependency in `nexus-backend` (`backend/api/requirements.txt`):**
   - *Symptom:* Rebuilt `nexus-backend` failed on boot with `ModuleNotFoundError: No module named 'psutil'` (imported via `backend/ai-service/local_engine/resource_manager.py`).
   - *Fix:* Added `psutil>=5.9.0` to `backend/api/requirements.txt` and rebuilt `nexus-backend`.

---

## 5. Final Container Status

Observed via `docker compose ps` after final rebuilds and browser verification:

| Container | Image | Status | Ports |
| :--- | :--- | :--- | :--- |
| `nexus-ai-service` | `nexus-ai-ai-service` | `Up 6 minutes (healthy)` | `8001->8001` |
| `nexus-backend` | `nexus-ai-backend` | `Up About a minute (healthy)` | `8000->8000` |
| `nexus-gateway` | `nexus-ai-gateway` | `Up 5 minutes (healthy)` | `8080->8080` |
| `nexus-web` | `nexus-ai-web` | `Up 5 minutes (healthy)` | `3000->3000` |
| `nexus-worker` | `nexus-ai-worker` | `Up 5 minutes` | `3000/tcp` |
| `nexus-postgres` | `postgres:16-alpine` | `Up About an hour (healthy)` | `5432->5432` |
| `nexus-qdrant` | `qdrant/qdrant:v1.13.6` | `Up About an hour (healthy)` | `6333-6334` |
| `nexus-redis` | `redis:7-alpine` | `Up About an hour (healthy)` | `6379->6379` |
| `nexus-n8n` | `n8nio/n8n:latest` | `Up About an hour` | `5678->5678` |

`docker inspect` on `nexus-ai-service` confirmed `OOMKilled=false`, `RestartCount=0`, `Status=running`.

---

## 6. Service-by-Service Synchronization Matrix

| Service | Rebuilt & Restarted | Synchronized Artifacts Verified | Status |
| :--- | :--- | :--- | :--- |
| `ai-service` | Yes | `runtime.py`, `inference.py`, `embedder.py`, `context_builder.py`, `engine.py`, `task_queue.py`, `coordinator.py`, `planner-agent/agent.py`, `main.py`, glibc `llama_cpp` `0.3.2`, `onnxruntime` `1.32.0`, `tokenizers` `1.0.1` | **PASS** |
| `web` | Yes | Next.js `15.1.0` production build (`221` routes), Prisma schema deploy check (`2` migrations found, no pending migrations), `/api/health` loop fix | **PASS** |
| `worker` | Yes | Rebuilt with `@nexus-ai/web`, started `worker.started` (`poll_interval_ms: 15000`) | **PASS** |
| `gateway` | Yes | Rebuilt with `?probe=live` health-loop fix | **PASS** |
| `backend` | Yes | Rebuilt with `model_router.py` (`81` lines), `health_service.py`, `psutil==7.2.2`, reporting `status: healthy` & `providers: {"nexus-local": true}` | **PASS** |

---

## 7. Persistent Volumes & Data Integrity

- **Docker Volumes Preserved:** `postgres_data`, `redis_data`, `qdrant_data`, `n8n_data`, `nexus_uploads` remained intact across all rebuilds and restarts.
- **PostgreSQL:** `pg_isready` succeeded; `nexus-web` startup `prisma migrate deploy` verified `2 migrations found`, `No pending migrations to apply`.
- **Redis:** `redis-cli ping` returned `PONG`.
- **Qdrant:** `http://qdrant:6333/readyz` returned `200 all shards are ready`. During live Hybrid RAG verification, a temporary Qdrant collection (`nexus_docker_refresh_verify`) was created, verified, and cleanly deleted (`200`) along with the test document (`doc_deleted=true`), leaving persistent knowledge collections unpolluted.

---

## 8. Mounted Local Models Verification (`/app/models`)

Verified untouched inside `nexus-ai-service`:
- `/app/models/llm/qwen2.5-1.5b-instruct-q4_k_m.gguf` — `1,117,320,736` bytes (`1065.6 MB`)
- `/app/models/llm/qwen2.5-0.5b-instruct-q4_k_m.gguf` — `491,400,032` bytes (`468.6 MB`)
- `/app/models/embeddings/all-MiniLM-L6-v2/onnx/model.onnx` — `90,405,214` bytes (`tokenizer.json` also present)
- `/app/models/MODEL_SETUP.md`, `/app/models/classifiers/`, `/app/models/rerankers/` — all present (7 trained scikit-learn models detected by `/api/v1/models/specialized`). Note: `scikit-learn 1.9.1` logs `InconsistentVersionWarning` when unpickling `1.7.0` joblib models, and they executed without breaking inference.

---

## 9. Phase 5 — Live Infrastructure & HTTP Endpoint Probes

Probed via HTTP with all containers up (`12/12` returned `200 OK`):
- `GET http://127.0.0.1:8001/health` -> `200` (`status: "healthy"`, `local_engine: "ready"`, `qdrant: "ready"`, `redis: "ready"`)
- `GET http://127.0.0.1:8001/api/v1/models/health?live=false` -> `200` (`status: "healthy"`, `2 local model(s) installed and ready to load`, `runtime_name: "llama-cpp-python"`)
- `GET http://127.0.0.1:8001/api/v1/models/specialized` -> `200` (`7` models listed)
- `GET http://127.0.0.1:8001/api/v1/agents/health` -> `200` (`registered_count: 13`, `enabled_count: 13`)
- `GET http://127.0.0.1:8001/api/v1/awse/health` -> `200` (`independent_mode: true`, `external_ai_required: false`, `specialized_models_installed: 7`)
- `GET http://127.0.0.1:8001/api/v1/knowledge/health` -> `200` (`embedding_status: "READY"`, `embedding_model: "all-MiniLM-L6-v2"`, `qdrant.reachable: true`)
- `GET http://127.0.0.1:8001/api/v1/memory/health` -> `200` (`postgres_connected: true`, `embedding_status: "READY"`, `qdrant.reachable: true`)
- `GET http://127.0.0.1:8001/api/v1/memory/dependencies` -> `200` (`offline_core_ready: true`, `external_ai_apis: "removed"`)
- `GET http://127.0.0.1:8080/health` -> `200` (`status: "healthy"`, `service: "nexus-gateway"`)
- `GET http://127.0.0.1:8000/v1/health` -> `200` (`status: "healthy"`, `providers: {"nexus-local": true}`, dependencies `postgres`, `redis`, `vector-store` `ready`)
- `GET http://127.0.0.1:3000/api/health` -> `200` (`status: "ok"`, `providersConfigured: ["nexus-local"]`, all dependencies `ready`)
- `GET http://127.0.0.1:6333/readyz` -> `200` (`all shards are ready`)

---

## 10. Phase 6 — Live Local Intelligence Verification Inside `nexus-ai-service`

Executed directly inside `nexus-ai-service` (`docker compose exec -T ai-service python -u -`):

1. **Local Model Discovery & Health:** `get_local_engine().get_health().status` = `"healthy"`; `2` GGUF models discovered (`qwen2.5-0.5b-instruct-q4_k_m`, `qwen2.5-1.5b-instruct-q4_k_m`). — **PASS**
2. **GGUF Model Load:** `load_model('auto')` loaded `qwen2.5-1.5b-instruct-q4_k_m` (`Q4_K_M`) in `29,337.89 ms`. — **PASS**
3. **CPU Inference:** `generate(...)` with `max_tokens=32, temperature=0.1` returned `'NEXUS_DOCKER_OK, local CPU inference is working.'` (`prompt_tokens=50`, `completion_tokens=14`, `latency_ms=9446.73`, `tokens_per_second=1.48`, `finish_reason='stop'`). — **PASS**
4. **384-Dim ONNX Embeddings:** `LocalEmbeddingEngine().embed([...])` produced normalized `384`-dimensional vectors (`l2_norm=1.0`, `status="READY"`). — **PASS**
5. **Qdrant & Hybrid RAG + Grounded Generation:** `QdrantIndexManager` (`384`-dim) and `LocalKnowledgeEngine` ingested a test document, retrieved grounded chunks with citation (`Citation(document_name='rag_check.txt', ...)`), generated `[1] NEXUS AI runs Qwen2.5-1.5B-Instruct Q4_K_M locally with 384-dim all-MiniLM-L6-v2 ONNX embeddings and Qdrant hybrid retrieval.`, and deleted the test document (`deleted=True`). — **PASS**
6. **AWSE Planning (`awse.engine.get_awse_engine().plan`):** Produced validated workflow `awse_1ef2988aaf88` (`domain: ["technology"]`, `complexity: "moderate"`, `selected_agents: ["planner", "reasoning", "critic", "validator"]`, `validation_status.valid: true`). — **PASS**
7. **Planner Agent Structured JSON Execution:** `execute_registered_agent('planner', ...)` completed (`execution_id: "exec_199eb4c16bb3"`, `status: "completed"`, `success: true`, `model_used: "nexus-local-llm"`, `provider_used: "nexus-local"`, `tokens_used: 486`, `retries: 1` after `50.0s` attempt-1 timeout, structured 3-step `subtasks` DAG `t1 -> t2 -> t3`). — **PASS**
8. **Model Unload:** `unload_model()` returned `{'unloaded': True}`. — **PASS**

---

## 11. Phase 7 — Live Web Application & Browser Verification (`verify_m9.mjs`)

Executed headless Google Chrome CDP (`verify_m9.mjs`) against live `http://localhost:3000` after all container rebuilds:

- **Authentication & Console Errors:** User registration returned `201 OK`; `consoleErrors: []` (`0` console errors across all routes and viewports). Notice `401 /api/auth/refresh` on initial unauthenticated check and `404 /favicon.ico` only.
- **Responsive Layout (`320`, `375`, `390`, `430`, `768`, `1024`, `1440`):** `overflow: false` (`scrollWidth <= innerWidth`) on every tested route and viewport:
  - `/intelligence-center` ("Local Intelligence Center")
  - `/intelligence-center/communication` ("Agent Bus & Execution Traces", showing `Registered Specialist Agents (13)`, `Enabled: 13`, `Dead Letters: 0`)
  - `/intelligence-center/dependencies` ("API Dependency & Offline Readiness", showing `External AI APIs (removed)`, `Offline Core: Ready`)
  - `/problem-understanding` ("Adaptive Workflow Synthesis Engine (AWSE)")
- **Observed Cross-Service Gaps (Documented Without Modifying App Architecture):**
  1. **`/intelligence-center` Overview Card Status (`PARTIAL`):** Screenshot `desktop_intelligence_center.png` displays `Local LLM (GGUF): MODEL_NOT_INSTALLED` because `apps/web/app/intelligence-center/page.tsx` reads `modelsHealth.local_engine.installed` (`boolean`), whereas `ai-service /api/v1/models/health` returns `local_engine.installed_models_count: 2` and `status: "healthy"` (not an `installed` boolean).
  2. **Web UI `/problem-understanding` Execute Button (`PARTIAL`):** Clicking "1. Plan Adaptive Workflow" and "2. Execute Real Workflow" succeeded cleanly at HTTP `200 OK` against refreshed `nexus-backend` (eliminating earlier `503 core-api unavailable` and stale `OPENAI_API_KEY` error), producing persisted run `exec_8ba4d65683`. However, `nexus-backend`'s local execution inside `nexus-backend` failed (`0/7 nodes`, `28%`) with `LOCAL_MODEL_NOT_AVAILABLE: Local NEXUS model engine is not yet initialized (Milestone 3)` because `llama-cpp-python` and `./models:/app/models:rw` live in `nexus-ai-service`, not `nexus-backend` (`backend/api` is a sibling container rather than forwarding `orchestrate/execute` inference to `ai-service:8001`). Direct AWSE & Planner execution inside `nexus-ai-service` passed completely (Section 10).

---

## 12. Container Log Inspection

- **`nexus-ai-service`:** Clean startup (`Application startup complete`), live UI BFF calls (`/api/v1/awse/health`, `/knowledge/health`, `/memory/health`, `/memory/dependencies`, `/agents/health`, `/awse/workflows`, `/trace`, `/messages`) all returned `200 OK` in `1–87 ms`.
- **`nexus-backend`:** Clean startup after adding `psutil`, `/v1/health` `200 OK`, `/v1/orchestration/plan` & `/v1/orchestration/executions` `200 OK`. One `POST /v1/orchestration/execute` run logged `agent.provider_error: LOCAL_MODEL_NOT_AVAILABLE` as noted in Section 11.
- **`nexus-gateway`:** Clean startup; `/health` returned `200 OK` (`healthy`), zero health-loop storm after fix.
- **`nexus-web` & `nexus-worker`:** `next start Ready in 849ms`, Prisma `No pending migrations to apply`, `worker.started` cleanly (`poll_interval_ms: 15000`).

---

## 13. Verification Classification Summary

| Verification Item | Classification | Notes |
| :--- | :--- | :--- |
| Compose validation, rebuild & restart (`ai-service`, `web`, `worker`, `gateway`, `backend`) | **PASS** | All images built & running cleanly |
| Persistent volumes & local GGUF/ONNX models untouched | **PASS** | Zero data loss or re-downloads |
| `llama-cpp-python==0.3.2` glibc Docker build & CPU inference | **PASS** | Verified `ldd`, `NEXUS_DOCKER_OK` output (`1.48 tok/s`) |
| `tokenizers 1.0.x` ONNX 384-dim embeddings + Qdrant Hybrid RAG | **PASS** | Normalized 384-dim vectors, live Qdrant citation & cleanup |
| Mutual `web <-> gateway` healthcheck loop eliminated | **PASS** | `/proc/net/tcp` clean (`28` lines), `gateway` & `web` `healthy` |
| Direct AWSE planning & Planner structured JSON inside `ai-service` | **PASS** | Validated 4-node DAG & completed JSON subtasks (`retries=1`) |
| Web UI pages & 7 viewports (`320px–1440px`), 0 console errors | **PASS** | Verified via headless Chrome CDP |
| `/intelligence-center` Local LLM KPI field mapping (`installed` vs `installed_models_count`) | **PARTIAL** | UI displays `MODEL_NOT_INSTALLED` despite `/api/v1/models/health` returning `2` models |
| Web UI → `nexus-backend` `/v1/orchestration/execute` runtime delegation to `nexus-ai-service` | **PARTIAL** | `nexus-backend` attempts local inference inside `nexus-backend` (no `/app/models` or `llama-cpp-python`), returning `LOCAL_MODEL_NOT_AVAILABLE` |
| Mobile Flutter app execution against refreshed Docker containers | **NOT VERIFIED** | Out of scope for this Docker container sync pass |

---

## 14. Files Modified During Docker Synchronization

Minimal build/runtime compatibility fixes only (no application architecture or feature changes):

- [backend/ai-service/Dockerfile](file:///c:/Users/jaswant%20karun/nexus-ai/backend/ai-service/Dockerfile) — compile `llama-cpp-python==0.3.2` from source (`-DGGML_NATIVE=OFF`) against Debian `glibc` + `libgomp1` instead of musl-linked prebuilt wheel.
- [backend/ai-service/knowledge/embedder.py](file:///c:/Users/jaswant%20karun/nexus-ai/backend/ai-service/knowledge/embedder.py) — add `tokenizers >= 1.0.0` (`Truncation`, `Padding`, `.compile()`) compatibility alongside `<1.0` API.
- [backend/gateway/main.py](file:///c:/Users/jaswant%20karun/nexus-ai/backend/gateway/main.py) — add `?probe=live` to `/health` and probe `web` via `/api/health?probe=live` to break mutual recursion.
- [apps/web/app/api/health/route.ts](file:///c:/Users/jaswant%20karun/nexus-ai/apps/web/app/api/health/route.ts) — probe `gateway` via `/health?probe=live`.
- [backend/ai-service/main.py](file:///c:/Users/jaswant%20karun/nexus-ai/backend/ai-service/main.py) — offload blocking Qdrant and Redis health probes via `asyncio.to_thread()`.
- [backend/api/requirements.txt](file:///c:/Users/jaswant%20karun/nexus-ai/backend/api/requirements.txt) — add `psutil>=5.9.0` required when importing `local_engine.resource_manager`.

---

## 15. Next Step Gate

Docker synchronization, rebuilding, container health stabilization, live container intelligence verification, and live Web UI verification are complete. Waiting for user review and explicit approval before proceeding to **Milestone 11**.
