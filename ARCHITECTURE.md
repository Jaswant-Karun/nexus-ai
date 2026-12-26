# NEXUS AI — System Architecture

NEXUS AI is a multi-tier monorepo combining a **Next.js 15 App Router** web platform (`apps/web`), a **Flutter** cross-platform client (`apps/mobile`), **Python FastAPI** microservices (`backend/api`, `backend/ai-service`, `backend/gateway`), **14 specialist agents** (`agents/`), **PostgreSQL 16 + Prisma 7**, **Redis 7**, and **Qdrant**.

---

## 1. Overall Platform Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        Web["Next.js 15 Web App (apps/web :3000)"]
        Mobile["Flutter Mobile & Web App (apps/mobile)"]
    end

    subgraph Edge["BFF & Gateway Layer"]
        NextAPI["Next.js API Routes (/api/*) + JWT/RBAC Middleware"]
        Gateway["FastAPI Edge Gateway (backend/gateway :8080)"]
    end

    subgraph Services["Backend & AI Services"]
        CoreAPI["Core Platform API / AWSE (backend/api :8000)"]
        AIService["AI Microservice / 14 Agents (backend/ai-service :8001)"]
        BgWorker["Background Job & Schedule Worker"]
    end

    subgraph Data["Persistence & Vector Stores"]
        Postgres[("PostgreSQL 16 (48 Prisma Models)")]
        Redis[("Redis 7 (Rate Limits, Locks, Cache)")]
        Qdrant[("Qdrant (Document & Memory Vectors)")]
        N8N["n8n Webhooks (Optional :5678)"]
    end

    subgraph Providers["Model & Search Providers"]
        LLM["Gemini / OpenAI / Anthropic / xAI / DeepSeek / Ollama"]
        Search["Tavily / Serper / Brave / SearXNG"]
    end

    Web --> NextAPI
    Mobile --> NextAPI
    Mobile --> Gateway
    NextAPI --> CoreAPI
    NextAPI --> AIService
    NextAPI --> BgWorker
    Gateway --> CoreAPI
    Gateway --> AIService

    NextAPI --> Postgres
    NextAPI --> Redis
    NextAPI --> Qdrant
    NextAPI --> N8N
    CoreAPI --> LLM
    CoreAPI --> Search
    AIService --> LLM
    AIService --> Qdrant
```

---

## 2. AWSE Execution Pipeline (Adaptive Workflow Synthesis Engine)

```mermaid
flowchart LR
    P["1. User Problem"] --> U["2. Problem Understanding (Objective, Constraints, Outcomes)"]
    U --> C["3. Domain & Complexity Classifier"]
    C --> S["4. Dynamic Agent & Tool Selection"]
    S --> DAG["5. Task-Specific Workflow DAG"]
    DAG --> W["6. Wave Execution (Parallel + Sequential)"]
    W --> RAG["7. RAG + External Research Evidence"]
    RAG --> QC["8. Critic & Validator Quality Control"]
    QC -->|Needs Revision (bounded)| W
    QC -->|Passed| R["9. Explainability + Final Report + PDF"]
```

---

## 3. Multi-Agent Collaboration

```mermaid
flowchart TD
    Orch["AWSE Orchestrator (backend/api)"] --> Plan["Planner Agent"]
    Plan --> G1["Parallel Research Wave"]
    subgraph G1["Parallel Wave"]
        Res["Research Agent"]
        Know["Knowledge Agent"]
        Search["Search Agent"]
        Mem["Memory Agent"]
    end
    G1 --> Synth["Reasoning / Analytics / Code / Recommendation / Summarizer"]
    Synth --> Critic["Critic Agent (Claims, Contradictions, Gaps)"]
    Critic --> Val["Validator Agent (Schema, Citations, Completion)"]
    Val --> Rep["Report Agent (Structured Solution Report)"]
```

---

## 4. Document Intelligence & RAG Pipeline

```mermaid
flowchart LR
    Up["File Upload (/api/storage/upload, /api/knowledge)"] --> Val["Type, Size & Threat Scan"]
    Val --> Ext["Text Extraction + OCR Fallback"]
    Ext --> Chk["Chunking & Metadata"]
    Chk --> Emb["Unified Embedding Provider"]
    Emb --> Qd[("Qdrant Vector Upsert")]
    Chk --> Pg[("PostgreSQL KnowledgeDocument & KnowledgeChunk")]
    Q["User Query (/api/knowledge/qa)"] --> Ret["Hybrid Vector + Lexical Retrieval"]
    Qd --> Ret
    Pg --> Ret
    Ret --> Ans["Grounded Answer with Citations"]
```

---

## 5. Durable Workflow Engine

```mermaid
stateDiagram-v2
    [*] --> RUNNING: startWorkflowExecution (Idempotency-Key + Redis Lock)
    RUNNING --> PAUSED_APPROVAL: Approval Gate / pauseWorkflowExecution
    PAUSED_APPROVAL --> RUNNING: approve / resumeWorkflowExecution
    RUNNING --> COMPLETED: All Active Waves Complete + Notification
    RUNNING --> FAILED: Fatal Node Error / Abandoned Cleanup
    RUNNING --> CANCELLED: cancelWorkflowExecution
    RUNNING --> RUNNING: Worker Restart Recovery (reset stale RUNNING nodes -> PENDING)
    FAILED --> RUNNING: retryWorkflowExecution
```

---

## 6. Cloud & On-Device Inference (Flutter Snapdragon Hybrid Architecture)

```mermaid
flowchart TD
    Input["Mobile Prompt (SnapdragonLabScreen)"] --> Shield["On-Device Privacy Shield (PII Scrubbing)"]
    Shield --> Probe["Capability Probe (QNN/Hexagon Libs vs CPU Fallback)"]
    Probe -->|Offline / Local Reference| Local["On-Device CPU Reference Engine (LocalMlEngine)"]
    Probe -->|QNN Verified on Snapdragon| NPU["On-Device NPU Runtime (Requires Hardware QNN Libs)"]
    Probe -->|Complex / Multi-Agent / Online| Cloud["Cloud AWSE & Multi-Model Router (/api/chat, /api/orchestration)"]
```
