<div align="center">

# ⚡ NEXUS AI
### **Adaptive Multi-Agent Decision Intelligence & Resilient Multi-Model Orchestration Platform**

[![Next.js 15](https://img.shields.io/badge/Next.js-15.1-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?style=for-the-badge&logo=postgresql)](https://www.postgresql.org/)
[![Prisma ORM](https://img.shields.io/badge/Prisma-7.9-2D3748?style=for-the-badge&logo=prisma)](https://www.prisma.io/)
[![Flutter](https://img.shields.io/badge/Flutter-Mobile_%26_Web-02569B?style=for-the-badge&logo=flutter)](https://flutter.dev/)
[![Multi-Agent](https://img.shields.io/badge/Agents-14_Autonomous_Fleet-7C3AED?style=for-the-badge)](#-multi-agent-fleet)

</div>

**NEXUS AI** is a full-stack adaptive multi-agent platform (`apps/web`, `apps/mobile`, `backend/api`, `backend/ai-service`, `backend/gateway`, `agents/`) built to transform complex user problems into synthesized workflow DAGs, coordinated multi-agent execution, grounded RAG/knowledge-graph evidence, Critic/Validator quality control, and exportable PDF reports.

---

## 📚 Technical Documentation Index

| Document | Scope |
| :--- | :--- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Overall platform, AWSE, Multi-Agent, RAG, Workflow Engine, and Hybrid Cloud/On-Device diagrams |
| [API_REFERENCE.md](API_REFERENCE.md) | Next.js BFF (`/api/*`), Core API (`8000`), AI Service (`8001`), and Gateway (`8080`) endpoints |
| [docs/TECHNICAL_REFERENCE.md](docs/TECHNICAL_REFERENCE.md) | Complete 24-section technical guide (setup, DB, security, Flutter, env vars, troubleshooting, limitations) |
| [docs/Presentation/snapdragon-demo-runbook.md](docs/Presentation/snapdragon-demo-runbook.md) | Repeatable live demonstration script for Snapdragon® AI Lab Build & Present Challenge |
| [docs/AI/snapdragon-hybrid-architecture.md](docs/AI/snapdragon-hybrid-architecture.md) | Verified on-device vs. cloud hybrid AI architecture & hardware honesty |

---

## 🛠 Fresh Clone Setup Guide

### Prerequisites
- **Node.js** `>= 22` and **pnpm** `9.x`
- **Python** `>= 3.11`
- **Docker Desktop** (for PostgreSQL 16, Redis 7, Qdrant v1.13.6, n8n, and containerized services)
- **Flutter SDK** `>= 3.x` (for `apps/mobile`)

### 1. Clone & Install Dependencies
```bash
git clone https://github.com/Jaswant-Karun/nexus-ai.git
cd nexus-ai
pnpm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` at the repository root and set your secrets and at least one AI provider key:
```bash
cp .env.example .env
```
Key variables to set in `.env`:
- `JWT_SECRET` (32+ random characters)
- `GOOGLE_AI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` (required for live LLM inference)
- Optional: `TAVILY_API_KEY` / `SERPER_API_KEY` (external search), `SMTP_*` / `RESEND_API_KEY` (email verification & password reset)

### 3. Option A — Full Docker Compose Stack (Recommended)
```bash
docker compose up -d --build
```
Services started:
- **Web App (`nexus-web`):** `http://localhost:3000`
- **Core API / AWSE (`nexus-backend`):** `http://localhost:8000`
- **AI Service (`nexus-ai-service`):** `http://localhost:8001`
- **API Gateway (`nexus-gateway`):** `http://localhost:8080`
- **PostgreSQL (`nexus-postgres`):** `localhost:5432`
- **Redis (`nexus-redis`):** `localhost:6379`
- **Qdrant (`nexus-qdrant`):** `http://localhost:6333`
- **n8n (`nexus-n8n`):** `http://localhost:5678`

Seed demo accounts inside PostgreSQL if starting from an empty database:
```bash
docker compose exec web pnpm --filter @nexus-ai/web db:seed
```

### 4. Option B — Local Development Mode
Start infrastructure containers:
```bash
docker compose up -d postgres redis qdrant
```
Generate Prisma client, run migrations, and seed:
```bash
pnpm --filter @nexus-ai/web db:generate
pnpm --filter @nexus-ai/web db:migrate:deploy
pnpm --filter @nexus-ai/web db:seed
```
Install Python dependencies (from repo root) and launch services in separate terminals:
```bash
python -m pip install -r backend/api/requirements.txt -r backend/ai-service/requirements.txt -r backend/gateway/requirements.txt

# Terminal 1 — Next.js Web
pnpm --filter @nexus-ai/web dev

# Terminal 2 — Core Platform API (AWSE)
cd backend/api && python -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# Terminal 3 — AI Service (14 Agents)
pnpm ai:dev
```

### 5. Flutter Mobile App (`apps/mobile`)
```bash
cd apps/mobile
flutter pub get
flutter run -d chrome   # or connected Android emulator / device
```
- Android emulator automatically defaults to `10.0.2.2:3000`; Web/desktop defaults to `localhost:3000`. Custom staging/production URLs can be set via `--dart-define` or **Settings → Server Connection** in the app.

---

## 🔑 Seeded Demo Accounts
> Created by `apps/web/prisma/seed.ts`:

| Role | Email | Password |
| :--- | :--- | :--- |
| **Administrator** | `admin@nexus.ai` | `Admin@nexus123!` |
| **Team Member** | `member@nexus.ai` | `Member@nexus123!` |

---

## 🧪 Running Tests & Quality Checks

```bash
# Web TypeScript check
pnpm --filter @nexus-ai/web typecheck

# Web & integration unit tests (Node test runner + tsx)
pnpm --filter @nexus-ai/web exec tsx --test --test-concurrency=1 ../../tests/unit/*.test.ts

# Python API & AWSE tests
pnpm test:python

# Flutter static analysis & tests
cd apps/mobile && flutter analyze && flutter test
```

---

## 📄 License
MIT License © 2026 Jaswant Karun.
