#!/bin/sh
set -e

echo "[nexus-web] Synchronizing PostgreSQL schema with Prisma..."
pnpm --filter @nexus-ai/web db:push

echo "[nexus-web] Launching Next.js production server..."
exec pnpm --filter @nexus-ai/web start
