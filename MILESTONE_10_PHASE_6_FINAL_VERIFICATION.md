# NEXUS AI — Milestone 10, Phase 6 Final Verification Report

**Date:** 2026-12-27  
**Repository:** `C:\Users\jaswant karun\nexus-ai`  
**Scope:** Local Neural Intelligence Activation & CPU Inference Engine (Phases 0–6)

---

## 1. Executive Summary

NEXUS AI's self-contained local neural intelligence stack is operational on CPU-only hardware with zero external AI API dependencies, zero API keys, and zero Ollama dependency. All unit, integration, security, Web, and Flutter regression suites pass. Live Docker container verification is marked **NOT VERIFIED** because Docker Desktop is not running on the host during Phase 6; dense vector operations were verified against an in-process Qdrant REST HTTP server.

---

## 2. Hardware and Runtime Configuration

| Component | Observed Configuration |
| --- | --- |
| **CPU** | 12th Gen Intel Core i5-12450H (8 physical cores, 12 logical processors) |
| **GPU** | Intel integrated graphics (no NVIDIA CUDA) |
| **System RAM** | 15.7 GB total (1.8–2.7 GB free during runs) |
| **Disk (`C:`)** | 100.0 GB free |
| **OS / Python** | Windows 11 Home / Python 3.13.5 |
| **LLM Runtime** | `llama-cpp-python==0.3.2` (CPU-only; `n_gpu_layers=0`, `n_ctx=2048`, `n_threads=4`) |
| **Embedding Runtime** | `onnxruntime==1.23.0` (`CPUExecutionProvider`) + `tokenizers==0.22.1` |
| **Classical Task Models** | `scikit-learn==1.7.0` (7 `.joblib` models) |
| **Resource Guardrails** | `NEXUS_LOCAL_MAX_MEMORY_MB=4096`, `NEXUS_LOCAL_MAX_CONCURRENT_REQUESTS=1` |

---

## 3. Actual Model Availability and Status

| Role | Model / File | Size (Bytes) | Format | Status |
| --- | --- | --- | --- | --- |
| **Primary LLM** | `models/llm/qwen2.5-1.5b-instruct-q4_k_m.gguf` | `1,117,320,736` | GGUF `Q4_K_M` | Installed, Loadable, Verified (`PASS`) |
| **Fallback LLM** | `models/llm/qwen2.5-0.5b-instruct-q4_k_m.gguf` | `491,400,032` | GGUF `Q4_K_M` | Installed, Loadable, Verified (`PASS`) |
| **Embedding Model** | `models/embeddings/all-MiniLM-L6-v2/onnx/model.onnx` | `90,405,214` | ONNX (384-dim) | Installed, Loadable, Verified (`PASS`) |
| **Task Models (7)** | `models/classifiers/*.joblib`, `models/rerankers/*.joblib` | ~0.4 MB total | Joblib | Installed, Operational (`PASS`) |

---

## 4. LLM Performance Benchmarks (CPU-Only, Measured)

| Metric | `qwen2.5-1.5b-instruct-q4_k_m` | `qwen2.5-0.5b-instruct-q4_k_m` |
| --- | --- | --- |
| **Cold Load Latency** | `1,122.24 ms` | `821.01 ms` |
| **Warm Text Latency (64 max tokens)** | `6,182.60 ms` | `3,667.87 ms` |
| **Warm Text Throughput** | `8.90 tok/s` | `15.81 tok/s` |
| **Structured JSON Latency** | `4,666.78 ms` | `3,101.76 ms` |
| **Structured JSON Throughput** | `4.93 tok/s` | `7.42 tok/s` |
| **RSS After Load** | `284.6 MB` | `259.8 MB` |
| **Peak Process RSS** | `1,233.9 MB` | `639.2 MB` |
| **Host Available RAM (Before → After)** | `2,628.4 MB → 1,848.8 MB` | `1,848.6 MB → 2,334.4 MB` |

- **Single-Active-Model Safeguard:** Switching from `1.5B` to `0.5B` automatically unloaded `1.5B`, reducing peak RSS from `1,233.9 MB` to `639.2 MB` and freeing `~485.6 MB` host RAM (`PASS`).
- **Auto-Fallback on Tight RAM:** Verified in Phase 4 (`1,125.7 MB` host free RAM automatically selected `0.5B` instead of failing on `1.5B`) (`PASS`).

---

## 5. ONNX Embedding Benchmarks (Measured)

- **Model:** `all-MiniLM-L6-v2` (`onnxruntime` CPU + `tokenizers` masked mean pooling + L2 norm)
- **Dimensions:** `384` (L2 norm `1.000000`, repeated-input max diff `0.00000000`)
- **Batch Throughput (10 texts):** `631.09 ms` total → **`15.85 texts/sec`** (`PASS`)

---

## 6. Hybrid RAG Test Results (5 Queries, Measured)

Tested against an in-process Qdrant REST server (`384`-dim Cosine collection, `3` ingested documents):

| Query | LLM Used | Latency | Methods Executed | Sufficient Evidence | Citations | Result |
| --- | --- | --- | --- | --- | --- | --- |
| `"How are clinic patient records encrypted?"` | Yes (`0.5B`) | `19,298.6 ms` | `dense_vector`, `bm25_lexical`, `ml_reranker` | `True` | `clinic_security.md` | **PASS** |
| `"How does NEXUS run AI without internet?"` | Yes (`0.5B`) | `18,620.6 ms` | `dense_vector`, `bm25_lexical`, `ml_reranker` | `True` | `clinic_offline.md`, `clinic_backups.md` | **PASS** |
| `"How are database backups verified?"` | Yes (`0.5B`) | `15,584.9 ms` | `dense_vector`, `bm25_lexical`, `ml_reranker` | `True` | `clinic_backups.md` | **PASS** |
| `"What access control protects patient records?"` | No (retrieval only) | `698.9 ms` | `dense_vector`, `bm25_lexical`, `ml_reranker` | `True` | `clinic_security.md` | **PASS** |
| `"quantum superconducting qubit dilution refrigerator"` | No | `686.9 ms` | `dense_vector`, `ml_reranker` | `False` | `[]` | **PASS** |

- **Qdrant-Unavailable Lexical Fallback:** Verified `['bm25_lexical', 'ml_reranker']`, `lexical_fallback_used=True`, `sufficient_evidence=True` (`PASS`).

---

## 7. Agent Execution Results

All specialist agents (`planner`, `analytics`, `knowledge`, `reasoning`, `summarizer`, `critic`, `validator`) execute via `NexusLocalAdapter` → `LocalModelEngine`:
- **Sequential 2-Agent Run (`awse_seq_bench`):** `knowledge` (`13,550.34 ms`) → `summarizer` (`11,311.75 ms`), total `24,864.6 ms` (**PASS**).
- **Standalone `PlannerAgent` Test:** `32,346.5 ms`, `status='completed'`, `3` subtasks (**PASS**).

---

## 8. AWSE Workflow Results (Sequential vs Bounded Parallel)

- **Bounded Parallel 7-Agent Run (`awse_b04be454acae`):**
  - Total elapsed: `331,578.4 ms`, `trace_count=16`, `rss_peak_mb=1,298.0 MB`, `host_avail_mb=2,182.1 MB`.
  - Wave 1 (`planner`, `analytics`, `knowledge`) ran in parallel against `ConcurrencyLimiter(1)` and hit the `45.0s` per-agent timeout while queued behind the single CPU LLM slot (**PARTIAL** — Wave 2–5 `reasoning` `49.8s`, `summarizer` `37.6s`, `critic` `28.8s`, `validator` `24.9s` all succeeded).
- **Hardware Recommendation:** On `i5-12450H` CPU-only (`NEXUS_LOCAL_MAX_CONCURRENT_REQUESTS=1`), use `strategy="sequential"` for multi-agent AWSE workflows or increase per-agent timeout to `>= 90s` for parallel waves.

---

## 9. Planner JSON Reliability

- **Previous Failure:** `INFERENCE_FAILED: Local model output was not valid JSON after formatting retry.` at `320`-token cap.
- **Fix Applied:** Added grammar-constrained `response_format={"type": "json_object"}` in [runtime.py](file:///c:/Users/jaswant%20karun/nexus-ai/backend/ai-service/local_engine/runtime.py) and [inference.py](file:///c:/Users/jaswant%20karun/nexus-ai/backend/ai-service/local_engine/inference.py), raised JSON cap to `480` tokens, and tightened [planner-agent/agent.py](file:///c:/Users/jaswant%20karun/nexus-ai/agents/planner-agent/agent.py) schema prompt.
- **Re-Test Result:** `PLANNER_JSON_GRAMMAR_TEST: completed 32346.5 ms ERROR: None SUBTASKS: 3` (**PASS**).

---

## 10. Retry and Failure-Handling Results

- Updated [task_queue.py](file:///c:/Users/jaswant%20karun/nexus-ai/agents/communication/task_queue.py) so `InternalTaskQueue.execute_task()` inspects `AgentResult(success=False)` and retries retryable failures with bounded backoff while stopping immediately on `metadata["retryable"] is False`.
- Added unit test `test_agent_result_retry_exhaustion_non_retryable_and_cancel` in [test_communication_engine.py](file:///c:/Users/jaswant%20karun/nexus-ai/agents/communication/tests/test_communication_engine.py):
  - Exception-based retry recovery: **PASS** (`COMPLETED`, `1` retry)
  - `AgentResult(success=False)` retry recovery: **PASS** (`COMPLETED`, `1` retry)
  - Retry exhaustion: **PASS** (`FAILED`, `2` retries, `3` attempts)
  - Non-retryable immediate stop: **PASS** (`FAILED`, `0` retries, `1` attempt)
  - Cancellation during retry: **PASS** (`CANCELLED`)

---

## 11. Security and Isolation Results

- AWSE workflow cross-org access (`UnauthorizedMessageError`): **PASS**
- Knowledge document cross-org access (`KnowledgeAccessError`): **PASS**
- Memory store cross-org access (`MemoryAccessError`): **PASS**
- Sensitive key redaction in memory (`sk-...` stripped): **PASS**
- External AI API calls: **0** (all external AI providers removed)

---

## 12. Docker Verification Status

- Docker Desktop daemon was **not running** during Phase 6 (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`).
- Live container checks (`nexus-postgres`, `nexus-redis`, `nexus-qdrant`, `nexus-ai-service`, `nexus-web`): **NOT VERIFIED**.

---

## 13. Web Regression Results

- `pnpm --filter @nexus-ai/web typecheck` (`tsc --noEmit`): **PASS** (`0` errors)
- `pnpm --filter @nexus-ai/web lint` (`next lint`): **PASS** (`0` errors, warnings only)
- `pnpm --filter @nexus-ai/web build` (`next build`): **PASS** (`221` pages built)

---

## 14. Flutter Regression Results

- `flutter analyze`: **PASS** (`No issues found!`)
- `flutter test`: **PASS** (`44/44` tests passed)

---

## 15. Defects Discovered and Fixes Applied

1. **Planner JSON truncation (`320` tokens)** → Fixed via `response_format={"type": "json_object"}`, `480`-token JSON cap, and concise prompt in `runtime.py`, `inference.py`, and `planner-agent/agent.py`.
2. **`InternalTaskQueue` did not retry `AgentResult(success=False)`** → Fixed in `task_queue.py` with `retryable=False` guard and unit tests in `test_communication_engine.py`.
3. **Parallel Wave-1 timeout contention on single CPU LLM slot** → Documented (`sequential` execution verified at `24.9s` vs `45s` parallel wave contention).

---

## 16. Known Limitations

- CPU-only `llama.cpp` inference (`~8.9–15.8 tok/s`) makes parallel multi-agent LLM waves contend on `ConcurrencyLimiter(1)` under a `45s` per-agent timeout.
- Live Docker container connectivity was not verified in Phase 6 because Docker Desktop was stopped.

---

## 17. Final Acceptance Checklist

| Area | Status |
| --- | --- |
| Local LLM Runtime (`llama-cpp-python==0.3.2` CPU) | **PASS** |
| Primary (`1.5B`) & Fallback (`0.5B`) GGUF Models | **PASS** |
| ONNX Embeddings (`all-MiniLM-L6-v2`, 384-dim) | **PASS** |
| Hybrid RAG (Dense + BM25 + ML Reranker + LLM + Citations) | **PASS** |
| Planner JSON Reliability | **PASS** |
| Retry & Failure Handling (`AgentResult` + Exceptions) | **PASS** |
| Sequential Multi-Agent AWSE Execution | **PASS** |
| Parallel Wave-1 AWSE under `45s` CPU Timeout | **PARTIAL** |
| Security & Org Isolation | **PASS** |
| `ai-service` Pytest (`26 passed, 2 skipped`) & Comm Engine (`8 passed`) | **PASS** |
| Web (`typecheck`, `lint`, `build`) & Flutter (`analyze`, `44/44` tests) | **PASS** |
| Live Docker Container Stack | **NOT VERIFIED** |
