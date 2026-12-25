#!/bin/sh
set -e

echo "[nexus-web] Applying Prisma production migrations..."
if ! pnpm --filter @nexus-ai/web db:migrate:deploy; then
  if [ "${PRISMA_AUTO_BASELINE:-false}" = "true" ]; then
    echo "[nexus-web] Marking baseline migration 0001_init applied and retrying deploy..."
    pnpm --filter @nexus-ai/web exec prisma migrate resolve --applied 0001_init --schema=prisma/schema.prisma || true
    pnpm --filter @nexus-ai/web db:migrate:deploy
  elif [ "${PRISMA_ALLOW_DB_PUSH:-false}" = "true" ]; then
    echo "[nexus-web] Falling back to prisma db push (PRISMA_ALLOW_DB_PUSH=true)..."
    pnpm --filter @nexus-ai/web db:push
  else
    echo "[nexus-web] Migration failed. Set PRISMA_AUTO_BASELINE=true once if upgrading an existing db-pushed database."
    exit 1
  fi
fi

echo "[nexus-web] Launching Next.js production server..."
exec pnpm --filter @nexus-ai/web start
