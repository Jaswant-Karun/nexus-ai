"""NEXUS AI — Memory Agent (persistent working & long-term memory storage, recall, and digest)."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import sys
import time
from collections import deque
from contextlib import closing
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

_MEM_DB = Path(__file__).resolve().parents[1] / ".nexus_agent_memory.db"


class MemoryItem(BaseModel):
    id: str
    content: str
    type: str = "episodic"
    importance: float = 0.5
    created_at: float = Field(default_factory=time.time)
    access_count: int = 0
    metadata: dict[str, Any] = Field(default_factory=dict)


class MemoryOutput(BaseModel):
    agent: str = "memory-agent"
    answer: str
    memories: list[dict[str, Any]] = Field(default_factory=list)
    tokens_used: int = 0
    model: str = "local"


class MemoryAgent(BaseSpecializedAgent):
    agent_type = "memory"

    def __init__(
        self,
        max_working: int = 20,
        max_long_term: int = 500,
        model: str | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("memory")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)
        self.working: deque[MemoryItem] = deque(maxlen=max_working)
        self.max_lt = max_long_term
        self._init_db()

    def _db_file(self) -> Path:
        override = os.getenv("MEMORY_AGENT_DB_PATH", "").strip()
        return Path(override) if override else _MEM_DB

    def _connect(self) -> sqlite3.Connection:
        p = self._db_file()
        p.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(p), timeout=5.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with closing(self._connect()) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS agent_memories (
                    id TEXT PRIMARY KEY,
                    content TEXT NOT NULL,
                    memory_type TEXT NOT NULL,
                    importance REAL NOT NULL,
                    created_at REAL NOT NULL,
                    access_count INTEGER NOT NULL,
                    metadata_json TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        if req.context.strip():
            importance = float(req.data.get("importance", 0.7))
            mem_type = str(req.data.get("memory_type", "long_term" if importance >= 0.6 else "episodic"))
            mem_id = self.store(req.context.strip(), memory_type=mem_type, importance=importance)
            return MemoryOutput(
                answer=f"Stored memory '{req.context.strip()}' (id: {mem_id}).",
                memories=[{"id": mem_id, "content": req.context.strip(), "type": mem_type, "importance": importance}],
            ).model_dump()

        action = str(req.data.get("action", "recall")).lower()
        if action == "summarize":
            digest, tok, model = self._summarise_with_meta(limit=req.top_k)
            return MemoryOutput(answer=digest, tokens_used=tok, model=model).model_dump()

        recalled = self.recall(req.task, top_k=req.top_k)
        answer = "\n".join(f"- [{r['type']}] {r['content']}" for r in recalled) or "No matching memories found."
        return MemoryOutput(answer=answer, memories=recalled).model_dump()

    def store(
        self,
        content: str,
        memory_type: str = "episodic",
        importance: float = 0.5,
        metadata: dict[str, Any] | None = None,
    ) -> str:
        item = MemoryItem(
            id=hashlib.md5(f"{content}{time.time()}".encode()).hexdigest()[:12],
            content=content,
            type=memory_type,
            importance=importance,
            metadata=metadata or {},
        )
        self.working.append(item)
        with closing(self._connect()) as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO agent_memories
                (id, content, memory_type, importance, created_at, access_count, metadata_json)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (item.id, item.content, item.type, item.importance, item.created_at, item.access_count, json.dumps(item.metadata)),
            )
            conn.commit()
        self._log("tool.memory_store", f"Stored memory {item.id}", metadata={"importance": importance})
        return item.id

    def recall(
        self,
        query: str,
        top_k: int = 5,
        memory_type: str | None = None,
    ) -> list[dict[str, Any]]:
        with closing(self._connect()) as conn:
            if memory_type:
                rows = conn.execute(
                    "SELECT * FROM agent_memories WHERE memory_type = ? ORDER BY rowid DESC LIMIT 200",
                    (memory_type,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM agent_memories ORDER BY rowid DESC LIMIT 200"
                ).fetchall()

        q_words = set(query.lower().split())
        scored: list[tuple[float, dict[str, Any]]] = []
        for row in rows:
            c_words = set(str(row["content"]).lower().split())
            overlap = len(q_words & c_words) / max(len(q_words), 1)
            score = overlap * 0.6 + float(row["importance"]) * 0.4
            scored.append(
                (
                    score,
                    {
                        "id": row["id"],
                        "content": row["content"],
                        "type": row["memory_type"],
                        "importance": float(row["importance"]),
                        "created_at": float(row["created_at"]),
                        "access_count": int(row["access_count"]) + 1,
                        "metadata": json.loads(row["metadata_json"] or "{}"),
                        "relevance_score": round(score, 4),
                    },
                )
            )
        scored.sort(key=lambda x: x[0], reverse=True)
        top = [item for _, item in scored[:top_k]]
        if top:
            with closing(self._connect()) as conn:
                conn.executemany(
                    "UPDATE agent_memories SET access_count = access_count + 1 WHERE id = ?",
                    [(t["id"],) for t in top],
                )
                conn.commit()
        return top

    def _summarise_with_meta(self, limit: int = 10) -> tuple[str, int, str]:
        with closing(self._connect()) as conn:
            rows = conn.execute(
                "SELECT content FROM agent_memories ORDER BY rowid DESC LIMIT ?",
                (limit,),
            ).fetchall()
        if not rows:
            return "No memories available.", 0, "local"
        text = "\n".join(f"- {r['content']}" for r in rows)
        resp = self.llm_chat([{"role": "user", "content": f"Summarize these memory entries concisely:\n{text}"}])
        return resp.content, resp.total_tokens, resp.model

    def summarise(self, limit: int = 10) -> str:
        ans, _, _ = self._summarise_with_meta(limit=limit)
        return ans

    def forget(self, memory_id: str) -> bool:
        with closing(self._connect()) as conn:
            cur = conn.execute("DELETE FROM agent_memories WHERE id = ?", (memory_id,))
            conn.commit()
            return cur.rowcount > 0

    def clear_working(self) -> None:
        self.working.clear()

    def stats(self) -> dict[str, int]:
        with closing(self._connect()) as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM agent_memories").fetchone()
            total_persisted = int(row["cnt"]) if row else 0
        return {
            "working_count": len(self.working),
            "long_term_count": total_persisted,
            "total": total_persisted,
        }


def create_agent(spec: AgentSpec | None = None) -> MemoryAgent:
    return MemoryAgent(spec=spec)


def run(task: str, context: str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=task, context=context))
    return res.data if res.success else {"agent": "memory-agent", "answer": "", "memories": [], "error": res.error}
