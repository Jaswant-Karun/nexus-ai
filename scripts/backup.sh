#!/usr/bin/env bash
set -euo pipefail

# NEXUS AI PostgreSQL + Qdrant Production Backup Script
# Stores compressed custom-format PostgreSQL dumps outside git-tracked directories.

DATABASE_URL="${DATABASE_URL:-}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"

if [[ -z "${DATABASE_URL}" ]]; then
  echo "[backup] ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "[backup] ERROR: pg_dump is not installed on PATH." >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"
PG_FILE="${BACKUP_DIR}/nexus_pg_${TIMESTAMP}.dump"

echo "[backup] Dumping PostgreSQL to ${PG_FILE}..."
pg_dump --format=custom --no-owner --no-privileges --dbname="${DATABASE_URL}" --file="${PG_FILE}"
sha256sum "${PG_FILE}" > "${PG_FILE}.sha256" 2>/dev/null || shasum -a 256 "${PG_FILE}" > "${PG_FILE}.sha256"

if [[ -n "${QDRANT_URL:-}" ]] && command -v curl >/dev/null 2>&1; then
  echo "[backup] Triggering Qdrant full storage snapshot at ${QDRANT_URL%/}/snapshots..."
  AUTH_HEADER=()
  if [[ -n "${QDRANT_API_KEY:-}" ]]; then
    AUTH_HEADER=(-H "api-key: ${QDRANT_API_KEY}")
  fi
  curl -fsSL -X POST "${AUTH_HEADER[@]}" "${QDRANT_URL%/}/snapshots" \
    -o "${BACKUP_DIR}/qdrant_snapshot_${TIMESTAMP}.json" || echo "[backup] WARN: Qdrant snapshot skipped/unavailable."
fi

echo "[backup] Pruning backups older than ${RETENTION_DAYS} day(s) in ${BACKUP_DIR}..."
find "${BACKUP_DIR}" -type f \( -name "nexus_pg_*.dump*" -o -name "qdrant_snapshot_*.json" \) -mtime +"${RETENTION_DAYS}" -delete 2>/dev/null || true

echo "[backup] Completed: ${PG_FILE}"
