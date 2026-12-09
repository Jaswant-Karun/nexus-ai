# NEXUS AI API Reference

NEXUS AI exposes a layered service architecture with clear boundaries across the Next.js Web BFF (`:3000`), FastAPI API Gateway (`:8080`), FastAPI Core Platform API (`:8000`), and FastAPI AI Microservice (`:8001`).

## Service Topology

| Service | Default Port | Owner | Responsibilities |
| :--- | :--- | :--- | :--- |
| **Web BFF (`apps/web`)** | `3000` | Next.js 15 | Auth, cookies/JWT/API tokens, Prisma CRUD, SSR, browser/mobile BFF proxies (`/api/*`) |
| **API Gateway (`backend/gateway`)** | `8080` | FastAPI | Central ingress routing, JWT/API token validation & claim propagation, rate limiting, retries, health aggregation |
| **Core Platform API (`backend/api`)** | `8000` | FastAPI | Multi-agent orchestration council (`/v1/orchestration/*`), model router, RAG ingest/search, memory, knowledge graph |
| **AI Microservice (`backend/ai-service`)** | `8001` | FastAPI | 13 specialist Python agents (`/api/v1/agents/*`), vector search, embeddings, reasoning, planner, NEXUS conversational agent |

## Detailed Guides

- [Gateway Routing, Resilience & Health](gateway-and-routing.md)
- [Authentication, RBAC & Token Lifecycle](authentication.md)
- [Core Backend & AI Service Endpoints](ai-and-backend.md)

## Standard Headers & Envelopes

- **Request Correlation:** Send optional `X-Request-Id` (UUID v4 or client trace ID). Every service generates one if omitted and echoes `X-Request-Id` on all responses and structured JSON logs.
- **Standard Success Envelope (Gateway / Web `apiSuccess`):**
  ```json
  {
    "success": true,
    "data": {},
    "request_id": "550e8400-e29b-41d4-a716-446655440000",
    "timestamp": "2026-12-09T14:00:00.000Z"
  }
  ```
- **Standard Error Envelope:**
  ```json
  {
    "success": false,
    "error": "ai-service is currently unavailable.",
    "code": "SERVICE_UNAVAILABLE",
    "detail": "Optional diagnostic context",
    "request_id": "550e8400-e29b-41d4-a716-446655440000",
    "timestamp": "2026-12-09T14:00:00.000Z"
  }
  ```
