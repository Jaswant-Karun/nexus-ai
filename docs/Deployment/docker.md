# Docker Compose Production Stack

## Prerequisites
- Docker Engine 24+ and Docker Compose v2
- `.env` created from `.env.example` or `.env.production.example` with a strong random `JWT_SECRET` (`openssl rand -hex 48`)

## Launch Core Stack
```bash
docker compose build
docker compose up -d
```

## Launch With Nginx Reverse Proxy & Monitoring Profiles
```bash
docker compose --profile production --profile monitoring up -d
```

## Migrations
`apps/web/docker-entrypoint.sh` automatically runs `pnpm --filter @nexus-ai/web db:migrate:deploy`.
If upgrading an existing database originally initialized with `prisma db push`, set `PRISMA_AUTO_BASELINE=true` once on first boot so `0001_init` is recorded cleanly in `_prisma_migrations`.
