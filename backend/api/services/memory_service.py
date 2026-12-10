"""Persistent Memory Service with SQLite + auto-migration, TTL expiration, policies, and optional Qdrant semantic sync."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib import request as urlrequest
from uuid import uuid4

from fastapi import HTTPException

from schemas.memory import (
    MemoryCreateRequest,
    MemoryItem,
    MemoryPolicy,
    MemorySearchRequest,
    MemoryUpdateRequest,
)

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_memory.db"
_LOCK = threading.RLock()


def _db_path() -> Path:
    configured = os.getenv("MEMORY_SQLITE_PATH", "").strip()
    return Path(configured) if configured else _DEFAULT_DB_PATH


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=UTC)
        return dt
    except Exception:
        return None


def _ensure_columns(conn: sqlite3.Connection) -> None:
    existing = {row[1] for row in conn.execute("PRAGMA table_info(memories)").fetchall()}
    migrations = {
        "project_id": "ALTER TABLE memories ADD COLUMN project_id TEXT",
        "approved": "ALTER TABLE memories ADD COLUMN approved INTEGER NOT NULL DEFAULT 1",
        "enabled": "ALTER TABLE memories ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1",
        "expires_at": "ALTER TABLE memories ADD COLUMN expires_at TEXT",
        "metadata_json": "ALTER TABLE memories ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}'",
    }
    for col, ddl in migrations.items():
        if col not in existing:
            conn.execute(ddl)


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS memories (
            id TEXT PRIMARY KEY,
            content TEXT NOT NULL,
            scope TEXT NOT NULL,
            namespace TEXT NOT NULL,
            importance INTEGER NOT NULL DEFAULT 50,
            project_id TEXT,
            approved INTEGER NOT NULL DEFAULT 1,
            enabled INTEGER NOT NULL DEFAULT 1,
            expires_at TEXT,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        )
        """
    )
    _ensure_columns(conn)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS memory_policies (
            namespace TEXT PRIMARY KEY,
            memory_enabled INTEGER NOT NULL DEFAULT 1,
            auto_approve_long_term INTEGER NOT NULL DEFAULT 0,
            short_term_ttl_hours INTEGER NOT NULL DEFAULT 24,
            working_ttl_hours INTEGER NOT NULL DEFAULT 4,
            long_term_retention_days INTEGER NOT NULL DEFAULT 90,
            agent_retention_days INTEGER NOT NULL DEFAULT 30,
            project_retention_days INTEGER NOT NULL DEFAULT 180
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_memories_ns_scope ON memories (namespace, scope)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_memories_project ON memories (namespace, project_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_memories_expires ON memories (expires_at)")
    conn.commit()
    return conn


def _parse_json(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        loaded = json.loads(str(raw or "{}"))
        return loaded if isinstance(loaded, dict) else {}
    except Exception:
        return {}


def _row_to_item(row: sqlite3.Row) -> MemoryItem:
    return MemoryItem(
        id=row["id"],
        content=row["content"],
        scope=row["scope"],
        namespace=row["namespace"],
        importance=int(row["importance"]),
        project_id=row["project_id"],
        approved=bool(row["approved"]),
        enabled=bool(row["enabled"]),
        expires_at=row["expires_at"],
        metadata=_parse_json(row["metadata_json"]),
        created_at=row["created_at"],
    )


def _prune_expired(conn: sqlite3.Connection, namespace: str | None = None) -> int:
    now = _now_iso()
    if namespace:
        cur = conn.execute(
            "DELETE FROM memories WHERE namespace = ? AND expires_at IS NOT NULL AND expires_at <= ?",
            (namespace, now),
        )
    else:
        cur = conn.execute(
            "DELETE FROM memories WHERE expires_at IS NOT NULL AND expires_at <= ?",
            (now,),
        )
    conn.commit()
    return cur.rowcount or 0


def _collection_for_namespace(namespace: str) -> str:
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", namespace.strip() or "local")
    return f"nexus_memories_{safe[:48]}"


def _sync_qdrant_index(item: MemoryItem) -> None:
    ai_url = os.getenv("AI_SERVICE_URL", "").strip()
    if not ai_url:
        return
    try:
        payload = json.dumps(
            {
                "collection": _collection_for_namespace(item.namespace),
                "documents": [item.content],
                "ids": [item.id],
                "embed_model": "auto",
                "metadata": [
                    {
                        "scope": item.scope,
                        "namespace": item.namespace,
                        "project_id": item.project_id or "",
                        "importance": item.importance,
                        "memory_id": item.id,
                    }
                ],
            }
        ).encode("utf-8")
        req = urlrequest.Request(
            f"{ai_url.rstrip('/')}/api/v1/vector-search/index",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlrequest.urlopen(req, timeout=1.5):
            pass
    except Exception:
        pass


def _sync_qdrant_delete(namespace: str, memory_id: str) -> None:
    ai_url = os.getenv("AI_SERVICE_URL", "").strip()
    if not ai_url:
        return
    try:
        payload = json.dumps(
            {
                "collection": _collection_for_namespace(namespace),
                "ids": [memory_id],
                "filter_key": "memory_id",
                "filter_value": memory_id,
            }
        ).encode("utf-8")
        req = urlrequest.Request(
            f"{ai_url.rstrip('/')}/api/v1/vector-search/delete",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlrequest.urlopen(req, timeout=1.5):
            pass
    except Exception:
        pass


def _query_qdrant_scores(namespace: str, query: str, limit: int) -> dict[str, float]:
    ai_url = os.getenv("AI_SERVICE_URL", "").strip()
    if not ai_url:
        return {}
    try:
        payload = json.dumps(
            {
                "collection": _collection_for_namespace(namespace),
                "query": query,
                "top_k": max(limit * 2, 10),
                "score_threshold": 0.0,
                "embed_model": "auto",
            }
        ).encode("utf-8")
        req = urlrequest.Request(
            f"{ai_url.rstrip('/')}/api/v1/vector-search/hybrid-search",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urlrequest.urlopen(req, timeout=1.5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        scores: dict[str, float] = {}
        for hit in data.get("hits", data.get("results", [])):
            meta = hit.get("metadata") or {}
            doc_id = str(meta.get("memory_id") or hit.get("id") or hit.get("document_id") or "")
            if doc_id:
                scores[doc_id] = max(scores.get(doc_id, 0.0), float(hit.get("score") or 0.0))
        return scores
    except Exception:
        return {}


def get_policy(namespace: str = "local") -> MemoryPolicy:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM memory_policies WHERE namespace = ?",
            (namespace,),
        ).fetchone()
        if not row:
            return MemoryPolicy(namespace=namespace)
        return MemoryPolicy(
            namespace=row["namespace"],
            memory_enabled=bool(row["memory_enabled"]),
            auto_approve_long_term=bool(row["auto_approve_long_term"]),
            short_term_ttl_hours=int(row["short_term_ttl_hours"]),
            working_ttl_hours=int(row["working_ttl_hours"]),
            long_term_retention_days=int(row["long_term_retention_days"]),
            agent_retention_days=int(row["agent_retention_days"]),
            project_retention_days=int(row["project_retention_days"]),
        )


def update_policy(policy: MemoryPolicy) -> MemoryPolicy:
    with _LOCK, closing(_connect()) as conn:
        conn.execute(
            """
            INSERT INTO memory_policies (
                namespace, memory_enabled, auto_approve_long_term,
                short_term_ttl_hours, working_ttl_hours, long_term_retention_days,
                agent_retention_days, project_retention_days
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(namespace) DO UPDATE SET
                memory_enabled = excluded.memory_enabled,
                auto_approve_long_term = excluded.auto_approve_long_term,
                short_term_ttl_hours = excluded.short_term_ttl_hours,
                working_ttl_hours = excluded.working_ttl_hours,
                long_term_retention_days = excluded.long_term_retention_days,
                agent_retention_days = excluded.agent_retention_days,
                project_retention_days = excluded.project_retention_days
            """,
            (
                policy.namespace,
                1 if policy.memory_enabled else 0,
                1 if policy.auto_approve_long_term else 0,
                policy.short_term_ttl_hours,
                policy.working_ttl_hours,
                policy.long_term_retention_days,
                policy.agent_retention_days,
                policy.project_retention_days,
            ),
        )
        conn.commit()
    return get_policy(policy.namespace)


def _compute_expires_at(payload: MemoryCreateRequest, policy: MemoryPolicy) -> str | None:
    now = datetime.now(UTC)
    if payload.ttl_hours is not None:
        return (now + timedelta(hours=payload.ttl_hours)).isoformat()
    if payload.scope == "working":
        return (now + timedelta(hours=policy.working_ttl_hours)).isoformat()
    if payload.scope in ("session", "conversation"):
        return (now + timedelta(hours=policy.short_term_ttl_hours)).isoformat()
    if payload.scope == "agent":
        return (now + timedelta(days=policy.agent_retention_days)).isoformat()
    if payload.scope == "project":
        return (now + timedelta(days=policy.project_retention_days)).isoformat()
    if payload.scope == "long_term":
        return (now + timedelta(days=policy.long_term_retention_days)).isoformat()
    return None


def store_memory(payload: MemoryCreateRequest) -> MemoryItem:
    policy = get_policy(payload.namespace)
    if not policy.memory_enabled:
        raise HTTPException(
            status_code=403,
            detail=f"Memory storage is disabled for namespace '{payload.namespace}'.",
        )

    memory_id = f"mem_{uuid4().hex[:12]}"
    created_at = _now_iso()
    expires_at = _compute_expires_at(payload, policy)
    approved = payload.approved
    if payload.scope == "long_term" and payload.metadata.get("suggested") and not policy.auto_approve_long_term:
        approved = False

    item = MemoryItem(
        id=memory_id,
        content=payload.content.strip(),
        scope=payload.scope,
        namespace=payload.namespace,
        importance=payload.importance,
        project_id=payload.project_id,
        approved=approved,
        enabled=payload.enabled,
        expires_at=expires_at,
        metadata=payload.metadata,
        created_at=created_at,
    )
    with _LOCK, closing(_connect()) as conn:
        _prune_expired(conn, payload.namespace)
        conn.execute(
            """
            INSERT INTO memories (
                id, content, scope, namespace, importance,
                project_id, approved, enabled, expires_at, metadata_json, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item.id,
                item.content,
                item.scope,
                item.namespace,
                item.importance,
                item.project_id,
                1 if item.approved else 0,
                1 if item.enabled else 0,
                item.expires_at,
                json.dumps(item.metadata),
                item.created_at,
            ),
        )
        conn.commit()
    if item.approved and item.enabled:
        _sync_qdrant_index(item)
    return item


def list_memories(
    namespace: str = "local",
    scope: str | None = None,
    project_id: str | None = None,
    include_unapproved: bool = True,
    limit: int = 100,
) -> list[MemoryItem]:
    with _LOCK, closing(_connect()) as conn:
        _prune_expired(conn, namespace)
        sql = "SELECT * FROM memories WHERE namespace = ?"
        params: list[Any] = [namespace]
        if scope:
            sql += " AND scope = ?"
            params.append(scope)
        if project_id:
            sql += " AND project_id = ?"
            params.append(project_id)
        if not include_unapproved:
            sql += " AND approved = 1"
        sql += " ORDER BY created_at DESC LIMIT ?"
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
    return [_row_to_item(r) for r in rows]


def update_memory(
    memory_id: str,
    payload: MemoryUpdateRequest,
    namespace: str | None = None,
) -> MemoryItem | None:
    with _LOCK, closing(_connect()) as conn:
        _prune_expired(conn, namespace)
        sql = "SELECT * FROM memories WHERE id = ?"
        params: list[Any] = [memory_id]
        if namespace:
            sql += " AND namespace = ?"
            params.append(namespace)
        row = conn.execute(sql, params).fetchone()
        if not row:
            return None

        new_content = payload.content.strip() if payload.content is not None else row["content"]
        new_importance = payload.importance if payload.importance is not None else int(row["importance"])
        new_approved = (1 if payload.approved else 0) if payload.approved is not None else int(row["approved"])
        new_enabled = (1 if payload.enabled else 0) if payload.enabled is not None else int(row["enabled"])

        conn.execute(
            """
            UPDATE memories
            SET content = ?, importance = ?, approved = ?, enabled = ?
            WHERE id = ?
            """,
            (new_content, new_importance, new_approved, new_enabled, memory_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM memories WHERE id = ?", (memory_id,)).fetchone()
    item = _row_to_item(updated)
    if item.approved and item.enabled:
        _sync_qdrant_index(item)
    else:
        _sync_qdrant_delete(item.namespace, item.id)
    return item


def search_memories(payload: MemorySearchRequest) -> list[MemoryItem]:
    policy = get_policy(payload.namespace)
    if not policy.memory_enabled:
        return []

    query_terms = [t for t in payload.query.lower().split() if len(t) > 1]
    qdrant_scores = _query_qdrant_scores(payload.namespace, payload.query, payload.limit)

    with _LOCK, closing(_connect()) as conn:
        _prune_expired(conn, payload.namespace)
        sql = "SELECT * FROM memories WHERE namespace = ? AND enabled = 1"
        params: list[Any] = [payload.namespace]
        if not payload.include_unapproved:
            sql += " AND approved = 1"
        if payload.scope:
            sql += " AND scope = ?"
            params.append(payload.scope)
        if payload.project_id:
            sql += " AND project_id = ?"
            params.append(payload.project_id)
        rows = conn.execute(sql, params).fetchall()

    items = [_row_to_item(r) for r in rows]
    scored: list[tuple[float, MemoryItem]] = []
    for item in items:
        lowered = item.content.lower()
        lexical_hits = sum(1 for term in query_terms if term in lowered)
        vector_score = qdrant_scores.get(item.id, 0.0)
        if query_terms and lexical_hits == 0 and vector_score <= 0.0:
            continue
        score = lexical_hits * 10.0 + vector_score * 15.0 + item.importance / 10.0
        scored.append((score, item))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [item for _, item in scored[: payload.limit]]


def delete_memory(memory_id: str, namespace: str | None = None) -> bool:
    with _LOCK, closing(_connect()) as conn:
        if namespace:
            row = conn.execute(
                "SELECT namespace FROM memories WHERE id = ? AND namespace = ?",
                (memory_id, namespace),
            ).fetchone()
            cur = conn.execute(
                "DELETE FROM memories WHERE id = ? AND namespace = ?",
                (memory_id, namespace),
            )
        else:
            row = conn.execute("SELECT namespace FROM memories WHERE id = ?", (memory_id,)).fetchone()
            cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
        conn.commit()
    deleted = (cur.rowcount or 0) > 0
    if deleted and row:
        _sync_qdrant_delete(row["namespace"], memory_id)
    return deleted


def clear_memories(namespace: str = "local", scope: str | None = None) -> int:
    with _LOCK, closing(_connect()) as conn:
        if scope:
            ids = [
                r["id"]
                for r in conn.execute(
                    "SELECT id FROM memories WHERE namespace = ? AND scope = ?",
                    (namespace, scope),
                ).fetchall()
            ]
            cur = conn.execute(
                "DELETE FROM memories WHERE namespace = ? AND scope = ?",
                (namespace, scope),
            )
        else:
            ids = [
                r["id"]
                for r in conn.execute(
                    "SELECT id FROM memories WHERE namespace = ?",
                    (namespace,),
                ).fetchall()
            ]
            cur = conn.execute("DELETE FROM memories WHERE namespace = ?", (namespace,))
        conn.commit()
    for mid in ids:
        _sync_qdrant_delete(namespace, mid)
    return cur.rowcount or 0
