# Gateway Routing, Resilience & Health

## Canonical Gateway Routing Table (`backend/gateway/main.py`)

| Gateway Route | Upstream Target | Auth Required | Retry Policy | Timeout |
| :--- | :--- | :--- | :--- | :--- |
| `GET /health` | Aggregates `core-api`, `ai-service`, `web-api` | Public | None (2.5s probe) | `3s` |
| `GET /health/ready` | Readiness check (`503` if both AI & Core offline) | Public | None | `3s` |
| `GET /api/v1/system/status` | Gateway + upstream dependency matrix | Authenticated | None | `3s` |
| `GET /api/v1/agents` | `ai-service:/api/v1/agents/list` | Authenticated | Up to 2 retries on `GET` `502/503/504`/connect | `30s` |
| `POST /api/v1/agents/run` | `ai-service:/api/v1/agents/run` | Authenticated + `agents:execute` | No auto-retry (non-idempotent) | `90s` |
| `* /api/v1/ai/{path}` | `ai-service:/api/v1/{path}` | Authenticated (`ADMIN` for export/test) | `GET/HEAD/OPTIONS` only | `90s` |
| `POST /api/v1/orchestration/{action}` | `core-api:/v1/orchestration/{action}` | Authenticated | No auto-retry | `90s` |
| `* /api/v1/{models,memory,knowledge,documents,rag}` | `core-api:/v1/{...}` | Authenticated | `GET/HEAD/OPTIONS` only | `30s` |
| `* /api/v1/{auth,tokens,workflows,org}` | `web-api:/api/{...}` | Route-dependent (`ADMIN` for `/org/*`) | `GET/HEAD/OPTIONS` only | `30s` |
| `* /v1/{path}` | `core-api:/v1/{path}` (`tokens` → `web-api:/api/tokens`) | Authenticated (except `/v1/health*`) | `GET/HEAD/OPTIONS` only | `30s`/`90s` |

## Upstream Propagation Headers

When forwarding verified requests, the Gateway and Next.js Web BFF (`apps/web/lib/backend-client.ts`) propagate:
- `X-Request-Id`: End-to-end trace identifier.
- `Authorization`: Forwarded Bearer JWT or `nx_*` API token.
- `X-User-Id`, `X-Org-Id`, `X-User-Role`, `X-Auth-Type`: Verified principal claims.
- `X-Gateway-Forwarded: true`: Added by FastAPI Gateway.

## Rate Limiting & Error Handling

- **Gateway Sliding Window:** `GATEWAY_RATE_LIMIT_REQUESTS` (default `120`) per `GATEWAY_RATE_LIMIT_WINDOW_S` (default `60s`) per client IP. Exceeded limits return `429` with `Retry-After` and `X-RateLimit-Remaining: 0`.
- **Service Unavailability (`503`):** Downstream connection refusals and unconfigured AI providers return HTTP `503` with `{ "success": false, "code": "SERVICE_UNAVAILABLE" }` instead of fabricated responses.
- **Timeouts (`504`):** Upstream read timeouts return HTTP `504` (`GATEWAY_TIMEOUT` / `UPSTREAM_TIMEOUT`).
