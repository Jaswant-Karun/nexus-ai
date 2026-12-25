#!/usr/bin/env bash
set -euo pipefail

# NEXUS AI PostgreSQL Recovery Script
# Usage: DATABASE_URL=... CONFIRM_RESTORE=YES ./scripts/restore.sh ./backups/nexus_pg_<ts>.dump

BACKUP_FILE="${1:-}"
DATABASE_URL="${DATABASE_URL:-}"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Usage: DATABASE_URL=<url> CONFIRM_RESTORE=YES $0 <path-to-dump-file>" >&2
  exit 1
fi

if [[ -z "${DATABASE_URL}" ]]; then
  echo "[restore] ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

if [[ "${CONFIRM_RESTORE:-}" != "YES" ]]; then
  echo "[restore] ABORTED: Set CONFIRM_RESTORE=YES to confirm overwriting target database." >&2
  exit 1
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "[restore] Verifying SHA-256 checksum..."
  (sha256sum -c "${BACKUP_FILE}.sha256" 2>/dev/null || shasum -a 256 -c "${BACKUP_FILE}.sha256")
fi

if ! command -v pg_restore >/dev/null 2>&1; then
  echo "[restore] ERROR: pg_restore is not installed on PATH." >&2
  exit 1
fi

echo "[restore] Restoring ${BACKUP_FILE}..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="${DATABASE_URL}" "${BACKUP_FILE}"

echo "[restore] Database restore finished successfully."
