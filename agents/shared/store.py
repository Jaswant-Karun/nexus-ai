"""NEXUS AI — Persistent SQLite store for agent configurations, execution history, logs, and metrics."""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_agents.db"


def _db_path() -> Path:
    configured = os.getenv("AGENT_DB_PATH", "").strip()
    return Path(configured) if configured else _DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS agent_configs (
            agent_type TEXT PRIMARY KEY,
            enabled INTEGER,
            default_model TEXT,
            temperature REAL,
            timeout_seconds REAL,
            max_retries INTEGER,
            permissions_json TEXT,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS agent_executions (
            execution_id TEXT PRIMARY KEY,
            agent_type TEXT NOT NULL,
            agent_name TEXT NOT NULL,
            version TEXT NOT NULL,
            task TEXT NOT NULL,
            status TEXT NOT NULL,
            success INTEGER NOT NULL,
            answer TEXT NOT NULL,
            structured_json TEXT NOT NULL,
            model_used TEXT NOT NULL,
            provider_used TEXT NOT NULL,
            tokens_used INTEGER NOT NULL,
            cost_usd REAL NOT NULL,
            duration_ms REAL NOT NULL,
            retries INTEGER NOT NULL,
            fallback_used INTEGER NOT NULL,
            error TEXT,
            logs_json TEXT NOT NULL,
            user_id TEXT,
            org_id TEXT,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_agent_exec_type_time ON agent_executions (agent_type, created_at)"
    )
    conn.commit()
    return conn


def get_config_override(agent_type: str) -> dict[str, Any] | None:
    with closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM agent_configs WHERE agent_type = ?",
            (agent_type,),
        ).fetchone()
    if row is None:
        return None
    return {
        "enabled": None if row["enabled"] is None else bool(row["enabled"]),
        "default_model": row["default_model"],
        "temperature": row["temperature"],
        "timeout_seconds": row["timeout_seconds"],
        "max_retries": row["max_retries"],
        "permissions": json.loads(row["permissions_json"]) if row["permissions_json"] else None,
        "updated_at": row["updated_at"],
    }


def upsert_config_override(agent_type: str, patch: dict[str, Any]) -> dict[str, Any]:
    existing = get_config_override(agent_type) or {}
    merged = {
        "enabled": patch.get("enabled", existing.get("enabled")),
        "default_model": patch.get("default_model", existing.get("default_model")),
        "temperature": patch.get("temperature", existing.get("temperature")),
        "timeout_seconds": patch.get("timeout_seconds", existing.get("timeout_seconds")),
        "max_retries": patch.get("max_retries", existing.get("max_retries")),
        "permissions": patch.get("permissions", existing.get("permissions")),
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    with closing(_connect()) as conn:
        conn.execute(
            """
            INSERT INTO agent_configs (
                agent_type, enabled, default_model, temperature,
                timeout_seconds, max_retries, permissions_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(agent_type) DO UPDATE SET
                enabled = excluded.enabled,
                default_model = excluded.default_model,
                temperature = excluded.temperature,
                timeout_seconds = excluded.timeout_seconds,
                max_retries = excluded.max_retries,
                permissions_json = excluded.permissions_json,
                updated_at = excluded.updated_at
            """,
            (
                agent_type,
                None if merged["enabled"] is None else int(bool(merged["enabled"])),
                merged["default_model"],
                merged["temperature"],
                merged["timeout_seconds"],
                merged["max_retries"],
                json.dumps(merged["permissions"]) if merged["permissions"] is not None else None,
                merged["updated_at"],
            ),
        )
        conn.commit()
    return merged


def record_execution(
    result: dict[str, Any],
    *,
    user_id: str | None = None,
    org_id: str | None = None,
) -> None:
    with closing(_connect()) as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO agent_executions (
                execution_id, agent_type, agent_name, version, task,
                status, success, answer, structured_json, model_used,
                provider_used, tokens_used, cost_usd, duration_ms, retries,
                fallback_used, error, logs_json, user_id, org_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(result["execution_id"]),
                str(result["agent_type"]),
                str(result["agent"]),
                str(result.get("version", "2.0.0")),
                str(result.get("task", ""))[:2000],
                str(result.get("status", "completed")),
                1 if result.get("success") else 0,
                str(result.get("answer", ""))[:12000],
                json.dumps(result.get("data", {})),
                str(result.get("model_used", "")),
                str(result.get("provider_used", "")),
                int(result.get("tokens_used", 0)),
                float(result.get("cost_usd", 0.0)),
                float(result.get("duration_ms", 0.0)),
                int(result.get("retries", 0)),
                1 if result.get("fallback_used") else 0,
                result.get("error"),
                json.dumps(result.get("logs", [])),
                user_id,
                org_id,
                str(result.get("timestamp") or datetime.now(timezone.utc).isoformat()),
            ),
        )
        conn.commit()


def list_executions(
    *,
    agent_type: str | None = None,
    status: str | None = None,
    limit: int = 50,
    org_id: str | None = None,
) -> list[dict[str, Any]]:
    clauses: list[str] = []
    params: list[Any] = []
    if agent_type:
        clauses.append("agent_type = ?")
        params.append(agent_type)
    if status:
        clauses.append("status = ?")
        params.append(status)
    if org_id:
        clauses.append("(org_id = ? OR org_id IS NULL)")
        params.append(org_id)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(min(max(limit, 1), 200))

    with closing(_connect()) as conn:
        rows = conn.execute(
            f"SELECT * FROM agent_executions {where_sql} ORDER BY rowid DESC LIMIT ?",
            tuple(params),
        ).fetchall()

    items: list[dict[str, Any]] = []
    for row in rows:
        items.append(
            {
                "execution_id": row["execution_id"],
                "agent_type": row["agent_type"],
                "agent": row["agent_name"],
                "version": row["version"],
                "task": row["task"],
                "status": row["status"],
                "success": bool(row["success"]),
                "answer": row["answer"],
                "data": json.loads(row["structured_json"] or "{}"),
                "model_used": row["model_used"],
                "provider_used": row["provider_used"],
                "tokens_used": int(row["tokens_used"]),
                "cost_usd": float(row["cost_usd"]),
                "duration_ms": float(row["duration_ms"]),
                "retries": int(row["retries"]),
                "fallback_used": bool(row["fallback_used"]),
                "error": row["error"],
                "logs": json.loads(row["logs_json"] or "[]"),
                "created_at": row["created_at"],
            }
        )
    return items


def get_agent_metrics(agent_type: str | None = None) -> dict[str, Any]:
    with closing(_connect()) as conn:
        if agent_type:
            rows = conn.execute(
                "SELECT * FROM agent_executions WHERE agent_type = ?",
                (agent_type,),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM agent_executions").fetchall()

    by_agent: dict[str, dict[str, Any]] = {}
    for row in rows:
        at = str(row["agent_type"])
        bucket = by_agent.setdefault(
            at,
            {
                "agent_type": at,
                "total_runs": 0,
                "success_runs": 0,
                "failed_runs": 0,
                "total_tokens": 0,
                "total_cost_usd": 0.0,
                "avg_duration_ms": 0.0,
                "_duration_sum": 0.0,
                "last_run_at": None,
            },
        )
        bucket["total_runs"] += 1
        if row["success"]:
            bucket["success_runs"] += 1
        else:
            bucket["failed_runs"] += 1
        bucket["total_tokens"] += int(row["tokens_used"])
        bucket["total_cost_usd"] = round(bucket["total_cost_usd"] + float(row["cost_usd"]), 6)
        bucket["_duration_sum"] += float(row["duration_ms"])
        bucket["last_run_at"] = row["created_at"]

    summaries: list[dict[str, Any]] = []
    for b in by_agent.values():
        runs = max(1, b["total_runs"])
        b["avg_duration_ms"] = round(b.pop("_duration_sum") / runs, 2)
        b["success_rate"] = round((b["success_runs"] / runs) * 100.0, 2)
        summaries.append(b)

    total_runs = sum(s["total_runs"] for s in summaries)
    success_runs = sum(s["success_runs"] for s in summaries)
    return {
        "total_executions": total_runs,
        "success_rate": round((success_runs / total_runs) * 100.0, 2) if total_runs else 0.0,
        "by_agent": summaries,
    }
