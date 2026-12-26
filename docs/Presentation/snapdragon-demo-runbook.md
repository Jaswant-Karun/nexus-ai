# NEXUS AI — Snapdragon® AI Lab Build & Present Challenge Demo Runbook

This runbook documents the repeatable live demonstration procedure using the actual NEXUS AI platform (no simulated AI execution).

---

## 1. Pre-Demo Checklist
1. Start the full stack:
   ```powershell
   docker compose up -d
   ```
2. Verify all services report healthy:
   - Web Health: `http://localhost:3000/api/health`
   - Core API (AWSE): `http://localhost:8000/health`
   - AI Service (14 Agents): `http://localhost:8001/health`
   - Qdrant Vector DB: `http://localhost:6333/readyz`
3. Confirm at least one LLM provider key (`GOOGLE_AI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`) is set in root `.env`.
4. Sign in with `admin@nexus.ai` (or a freshly registered account).

---

## 2. Core Cloud AWSE Demonstration (Web & Tablet/Mobile)
1. Open **`/problem-understanding`** (Web) or **Workflows → AWSE Problem Studio** (Flutter Mobile).
2. Select the sample fixture **"Healthcare Clinics (Sample Demo)"** or enter verbatim:
   > *"Analyze the feasibility of launching a low-cost AI-powered healthcare appointment platform for small clinics. Identify the required architecture, technology stack, risks, privacy requirements, estimated development roadmap and recommended implementation strategy."*
3. Click **Analyze & Plan** (`POST /api/orchestration/plan`) to show live:
   - Problem interpretation (objective, constraints, expected outcomes)
   - Domain & complexity classification (`healthcare` / `high`)
   - Dynamic agent selection (`research`, `knowledge`, `planner`, `reasoning`, `recommendation`, `critic`, `validator`)
   - Synthesized Workflow DAG
4. Click **Execute Agent Council** (`POST /api/orchestration/execute`) to stream/track live execution:
   - Parallel & sequential agent execution status
   - Knowledge retrieval (RAG) & external research evidence panel (when configured)
   - Critic review & Validator schema/citation checks
   - Explainability metadata & final recommendation
5. Click **Generate Solution Report** (`POST /api/reports`) and **Export PDF** (`GET /api/reports/:id/export?format=pdf`) to produce the downloadable report.
6. On **Flutter Mobile** (`apps/mobile`), show the vertical workflow timeline (`WorkflowExecutionScreen` / `DagExecutionScreen`), tap **Refresh** or reopen the project to show persisted PostgreSQL state.

---

## 3. On-Device vs. Cloud Hybrid Demonstration (Snapdragon AI Lab)
1. On Flutter Mobile, open **Settings → Snapdragon® AI Lab** (`SnapdragonLabScreen`).
2. Show the live hardware capability probe (`SnapdragonAiService.probeCapabilities`):
   - **On-Device Privacy Shield / PII Scrubbing:** Runs locally on-device before any cloud prompt leaves the phone.
   - **Hybrid Routing Decision:** Clearly distinguishes **On-Device (CPU / QNN when Hexagon NPU runtime libraries are present)** from **Cloud Multi-Agent Orchestration** (`core-api` + `ai-service`).
   - **Note:** On non-Snapdragon host/emulator hardware, `SnapdragonLabScreen` explicitly reports CPU fallback and never falsely claims Hexagon NPU acceleration.
