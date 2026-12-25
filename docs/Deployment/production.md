# Production Verification, Backups, Monitoring & Mobile Release

## 1. Environment Preflight
Verify required variables, strong `JWT_SECRET`, SSL settings, Redis, and Qdrant keys:
```bash
pnpm --filter @nexus-ai/web exec tsx ../../scripts/check-prod-env.ts
```

## 2. Health, Readiness & Prometheus Metrics
- Web liveness: `GET /api/health?probe=live`
- Web readiness (Postgres, Redis, Qdrant, Core API, AI Service, Gateway): `GET /api/health`
- Prometheus metrics (`Bearer $METRICS_SCRAPE_TOKEN` or `ADMIN` session): `GET /api/metrics`
- Gateway / Core API / AI Service: `GET /health` (`8080`, `8001`) and `GET /v1/health` (`8000`)

## 3. Database Backup & Recovery
Never commit `.dump` files or database exports to git. Store them outside the repo or in encrypted object storage (`BACKUP_DIR=/var/backups/nexus`):
```bash
# Backup PostgreSQL + trigger Qdrant snapshot
DATABASE_URL="$DATABASE_URL" QDRANT_URL="$QDRANT_URL" QDRANT_API_KEY="$QDRANT_API_KEY" BACKUP_DIR=/var/backups/nexus ./scripts/backup.sh

# Verified Restore (requires explicit confirmation)
DATABASE_URL="$DATABASE_URL" CONFIRM_RESTORE=YES ./scripts/restore.sh /var/backups/nexus/nexus_pg_<timestamp>.dump
```

## 4. Mobile (Flutter) Production Builds
Android `network_security_config.xml` enforces HTTPS for all remote domains and restricts cleartext HTTP strictly to `localhost`, `127.0.0.1`, and `10.0.2.2`.
```bash
cd apps/mobile
flutter build apk --release \
  --dart-define=NEXUS_ENV=production \
  --dart-define=NEXUS_PRODUCTION_BASE_URL=https://app.example.com \
  --dart-define=NEXUS_GATEWAY_URL=https://gateway.example.com
```
