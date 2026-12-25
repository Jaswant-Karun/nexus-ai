# NEXUS AI Deployment Architecture & Runbook

This directory documents how to run, validate, deploy, back up, and monitor **NEXUS AI** across Docker Compose, Vercel + Render hybrid cloud, and Flutter mobile clients.

## Topology Summary

| Service | Runtime | Port | Role |
| :--- | :--- | :--- | :--- |
| `web` (`apps/web`) | Next.js 15 / Node 22 | `3000` | Web UI, Auth BFF, Prisma DB access, SSE streaming, `/api/health`, `/api/metrics` |
| `worker` (`apps/web/scripts/run-worker.ts`) | Node 22 + `tsx` | — | Dedicated background job runner (AI document queue, schedules, memory expiry) |
| `gateway` (`backend/gateway`) | FastAPI / Python 3.11 | `8080` | Edge router, CORS, JWT/API token propagation, Redis-backed rate limits |
| `backend` (`backend/api`) | FastAPI / Python 3.11 | `8000` | Core platform API (`/v1/orchestration`, `/v1/memory`, `/v1/documents`, `/v1/health`) |
| `ai-service` (`backend/ai-service`) | FastAPI / Python 3.11 | `8001` | Multi-provider LLM inference, embeddings, Qdrant RAG, Tesseract OCR, 13 AI agents |
| `postgres` | PostgreSQL 16 | `5432` | Primary relational database (Prisma schema + SQL migrations) |
| `redis` | Redis 7 | `6379` | Distributed rate limiting (`nx:rl:*`, `nx:gw:rl:*`) & worker sweep lock (`nx:lock:*`) |
| `qdrant` | Qdrant 1.13 | `6333` | Vector search index (`QDRANT_API_KEY` supported) |
| `nginx` (`--profile production`) | Nginx 1.27 | `80` | Reverse proxy routing `/v1/*` and `/api/v1/*` to `gateway:8080` and UI/BFF to `web:3000` |

## Deployment Guides

- [Docker Compose & Reverse Proxy](file:///docs/Deployment/docker.md)
- [Cloud Deployment (Vercel + Render)](file:///docs/Deployment/cloud.md)
- [Production Checklist, Backups, Monitoring & Mobile Builds](file:///docs/Deployment/production.md)
