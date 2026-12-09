from __future__ import annotations

import os
import re
import sqlite3
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from schemas.memory import MemoryCreateRequest, MemoryItem, MemorySearchRequest

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_memory.db"


def _db_path() -> Path:
	configured = os.getenv("MEMORY_SQLITE_PATH", "").strip()
	return Path(configured) if configured else _DEFAULT_DB_PATH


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
			importance INTEGER NOT NULL,
			created_at TEXT NOT NULL
		)
		"""
	)
	conn.execute(
		"CREATE INDEX IF NOT EXISTS idx_memories_ns_scope ON memories (namespace, scope, created_at)"
	)
	conn.commit()
	return conn


def _row_to_item(row: sqlite3.Row) -> MemoryItem:
	return MemoryItem(
		id=str(row["id"]),
		content=str(row["content"]),
		scope=row["scope"],
		namespace=str(row["namespace"]),
		importance=int(row["importance"]),
		created_at=str(row["created_at"]),
	)


def store_memory(request: MemoryCreateRequest) -> MemoryItem:
	item = MemoryItem(
		id=f"mem_{uuid4().hex[:12]}",
		content=request.content.strip(),
		scope=request.scope,
		namespace=request.namespace,
		importance=request.importance,
		created_at=datetime.now(UTC).isoformat(),
	)
	with closing(_connect()) as conn:
		conn.execute(
			"INSERT INTO memories (id, content, scope, namespace, importance, created_at) VALUES (?, ?, ?, ?, ?, ?)",
			(item.id, item.content, item.scope, item.namespace, item.importance, item.created_at),
		)
		conn.commit()
	return item


def list_memories(namespace: str, scope: str | None = None) -> list[MemoryItem]:
	with closing(_connect()) as conn:
		if scope is None:
			rows = conn.execute(
				"SELECT id, content, scope, namespace, importance, created_at FROM memories WHERE namespace = ? ORDER BY rowid DESC",
				(namespace,),
			).fetchall()
		else:
			rows = conn.execute(
				"SELECT id, content, scope, namespace, importance, created_at FROM memories WHERE namespace = ? AND scope = ? ORDER BY rowid DESC",
				(namespace, scope),
			).fetchall()
	return [_row_to_item(r) for r in rows]


def search_memories(request: MemorySearchRequest) -> list[MemoryItem]:
	terms = _terms(request.query)
	candidates = list_memories(request.namespace)
	if not terms:
		return candidates[: request.limit]
	ranked = sorted(
		candidates,
		key=lambda item: (len(terms & _terms(item.content)), item.importance),
		reverse=True,
	)
	return [item for item in ranked if terms & _terms(item.content)][: request.limit]


def delete_memory(memory_id: str) -> bool:
	with closing(_connect()) as conn:
		cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
		conn.commit()
		return cur.rowcount > 0


def clear_memories(namespace: str, scope: str | None = None) -> int:
	with closing(_connect()) as conn:
		if scope is None:
			cur = conn.execute("DELETE FROM memories WHERE namespace = ?", (namespace,))
		else:
			cur = conn.execute(
				"DELETE FROM memories WHERE namespace = ? AND scope = ?",
				(namespace, scope),
			)
		conn.commit()
		return int(cur.rowcount or 0)


def _terms(value: str) -> set[str]:
	return set(re.findall(r"[a-z0-9]{3,}", value.lower()))
