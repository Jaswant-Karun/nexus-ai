# Cloud Deployment (Vercel + Render + Managed Databases)

## 1. Managed Data Layer
- **PostgreSQL:** Render Managed PostgreSQL, Neon, or Supabase (`?sslmode=require`, set `PG_SSL=true`, `PG_POOL_MAX=20`). Apply migrations via `pnpm --filter @nexus-ai/web db:migrate:deploy`.
- **Redis:** Render Key Value / Upstash Redis (`rediss://...` TLS recommended).
- **Qdrant:** Qdrant Cloud cluster (`QDRANT_URL=https://...`, `QDRANT_API_KEY=...`).

## 2. Backend & Worker Services on Render
Import the root `render.yaml` Blueprint to provision:
- `nexus-core-api` (`/v1/health/ready`)
- `nexus-ai-service` (`/health`)
- `nexus-gateway` (`/health`)
- `nexus-bg-worker` (`pnpm --filter @nexus-ai/web worker:start`)
- `nexus-postgres` & `nexus-redis`

Set all `sync: false` secrets in Render Environment Groups before first deploy.

## 3. Next.js Frontend on Vercel
Root `vercel.json` builds `@nexus-ai/web` (`apps/web`). Configure Vercel environment variables:
- `DATABASE_URL`, `REDIS_URL`, `QDRANT_URL`, `QDRANT_API_KEY`
- `CORE_API_URL`, `AI_SERVICE_URL`, `GATEWAY_URL`, `NEXT_PUBLIC_APP_URL`
- `CORS_ALLOWED_ORIGINS`, `TRUSTED_ORIGINS`, `JWT_SECRET`, `AUTH_COOKIE_SECURE=true`
- `DISABLE_BG_JOB_WORKER=1` (background jobs must execute on `nexus-bg-worker`, never inside serverless invocations)
