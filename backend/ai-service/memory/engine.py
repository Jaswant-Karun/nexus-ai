"""NEXUS Local Memory Engine combining layered MemoryStore, KnowledgeGraph, and EventBus."""

from __future__ import annotations

import threading
from typing import Any

from agents.communication.event_bus import InternalEventBus
from agents.communication.message import InternalMessage
from agents.communication.message_types import MessageType
from memory.graph import LocalKnowledgeGraph
from memory.store import LocalMemoryStore


class LocalMemoryEngine:
    """Unified Local Memory & Knowledge Graph Engine."""

    def __init__(
        self,
        *,
        store: LocalMemoryStore | None = None,
        graph: LocalKnowledgeGraph | None = None,
        event_bus: InternalEventBus | None = None,
    ) -> None:
        self.store = store or LocalMemoryStore()
        self.graph = graph or LocalKnowledgeGraph()
        self.event_bus = event_bus
        if self.event_bus is not None:
            self.event_bus.subscribe(
                "memory",
                self._on_bus_message,
                message_types={MessageType.MEMORY_REQUEST},
            )

    def _on_bus_message(self, msg: InternalMessage) -> None:
        if self.event_bus is None:
            return
        query = str(msg.payload.get("query") or "")
        org_id = str(msg.payload.get("organization_id") or "default")
        user_id = str(msg.payload.get("user_id") or "system")
        if not query:
            return
        res = self.store.search(query=query, organization_id=org_id, user_id=user_id, top_k=int(msg.payload.get("top_k") or 5))
        self.event_bus.publish(
            InternalMessage(
                workflow_id=msg.workflow_id,
                execution_id=msg.execution_id,
                task_id=msg.task_id,
                sender_agent="memory",
                receiver_agent=msg.sender_agent,
                message_type=MessageType.MEMORY_RESPONSE,
                payload=res.model_dump(),
                correlation_id=msg.correlation_id,
                parent_message_id=msg.message_id,
            )
        )

    def emit_memory_event(self, *, event_type: MessageType, memory_id: str, organization_id: str) -> None:
        if self.event_bus is None:
            return
        self.event_bus.publish(
            InternalMessage(
                sender_agent="memory",
                receiver_agent="*",
                message_type=event_type,
                payload={"memory_id": memory_id, "organization_id": organization_id},
            )
        )

    def health(self) -> dict[str, Any]:
        emb = self.store.embedder.get_health()
        qd = self.store.qdrant.health()
        pg_ok = False
        conn = self.store._pg_connect()
        if conn is not None:
            pg_ok = True
            conn.close()
        return {
            "status": "healthy",
            "postgres_connected": pg_ok,
            "embedding_status": emb.status,
            "lexical_fallback_available": True,
            "qdrant": qd,
        }


_MEM_LOCK = threading.Lock()
_MEM_SINGLETON: LocalMemoryEngine | None = None


def get_memory_engine() -> LocalMemoryEngine:
    global _MEM_SINGLETON
    with _MEM_LOCK:
        if _MEM_SINGLETON is None:
            _MEM_SINGLETON = LocalMemoryEngine()
        return _MEM_SINGLETON
