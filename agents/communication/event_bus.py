"""NEXUS-owned internal agent event bus (in-process baseline, optional Redis transport)."""

from __future__ import annotations

import logging
import threading
from collections import defaultdict, deque
from typing import Any, Callable

from agents.communication.message import InternalMessage
from agents.communication.message_types import MessageStatus, MessageType
from agents.communication.serializer import sanitize_message_for_trace, serialize_message

logger = logging.getLogger("nexus.communication.event_bus")

SubscriberFn = Callable[[InternalMessage], None]


class InternalEventBus:
    """Thread-safe internal event bus with deduplication, filtering, and bounded history."""

    def __init__(self, *, max_history: int = 2000, redis_client: Any = None) -> None:
        self._lock = threading.RLock()
        self._subscribers: dict[str, list[tuple[SubscriberFn, set[MessageType] | None]]] = defaultdict(list)
        self._seen_message_ids: deque[str] = deque(maxlen=max_history * 2)
        self._seen_set: set[str] = set()
        self._history: deque[InternalMessage] = deque(maxlen=max_history)
        self._dead_letters: deque[dict[str, Any]] = deque(maxlen=500)
        self._redis = redis_client
        self._closed = False

    def subscribe(
        self,
        agent_id: str,
        handler: SubscriberFn,
        *,
        message_types: set[MessageType] | None = None,
    ) -> None:
        with self._lock:
            self._subscribers[agent_id.strip().lower()].append((handler, message_types))

    def unsubscribe(self, agent_id: str) -> None:
        with self._lock:
            self._subscribers.pop(agent_id.strip().lower(), None)

    def publish(self, message: InternalMessage) -> bool:
        with self._lock:
            if self._closed:
                return False
            if message.message_id in self._seen_set:
                return False
            if len(self._seen_message_ids) == self._seen_message_ids.maxlen:
                oldest = self._seen_message_ids.popleft()
                self._seen_set.discard(oldest)
            self._seen_message_ids.append(message.message_id)
            self._seen_set.add(message.message_id)

            delivered = message.model_copy(update={"status": MessageStatus.DELIVERED})
            self._history.append(delivered)

            target = message.receiver_agent.strip().lower()
            targets = list(self._subscribers.keys()) if target == "*" else [target]
            handlers: list[tuple[SubscriberFn, set[MessageType] | None]] = []
            for t in targets:
                handlers.extend(self._subscribers.get(t, []))

        # Deliver outside lock so handlers can publish responses without deadlocking
        for fn, type_filter in handlers:
            if type_filter and message.message_type not in type_filter:
                continue
            try:
                fn(delivered)
            except Exception as exc:
                logger.warning("subscriber_failed message_id=%s err=%s", message.message_id, exc)
                with self._lock:
                    self._dead_letters.append({
                        "message_id": message.message_id,
                        "receiver": message.receiver_agent,
                        "error": str(exc),
                    })

        if self._redis is not None:
            try:
                self._redis.publish(f"nexus:agent:{target}", serialize_message(delivered))
            except Exception as exc:
                logger.debug("optional_redis_publish_skipped err=%s", exc)
        return True

    def get_history(
        self,
        *,
        workflow_id: str | None = None,
        execution_id: str | None = None,
        correlation_id: str | None = None,
        limit: int = 200,
    ) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._history)
        if workflow_id:
            items = [m for m in items if m.workflow_id == workflow_id]
        if execution_id:
            items = [m for m in items if m.execution_id == execution_id]
        if correlation_id:
            items = [m for m in items if m.correlation_id == correlation_id]
        return [sanitize_message_for_trace(m) for m in items[-limit:]]

    def get_dead_letters(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._dead_letters)

    def shutdown(self) -> None:
        with self._lock:
            self._closed = True
            self._subscribers.clear()
