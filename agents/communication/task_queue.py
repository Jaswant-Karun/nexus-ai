"""Bounded priority task queue with cancellation, retries, deadlines, and concurrency limits."""

from __future__ import annotations

import concurrent.futures
import heapq
import threading
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from agents.communication.exceptions import TaskQueueFullError

TaskState = Literal["PENDING", "RUNNING", "COMPLETED", "FAILED", "CANCELLED"]


@dataclass(order=True)
class QueuedTask:
    sort_priority: int
    created_at: float
    task_id: str = field(compare=False)
    idempotency_key: str = field(compare=False)
    fn: Callable[[], Any] = field(compare=False)
    max_retries: int = field(default=1, compare=False)
    timeout_s: float = field(default=30.0, compare=False)
    retries: int = field(default=0, compare=False)
    state: TaskState = field(default="PENDING", compare=False)
    result: Any = field(default=None, compare=False)
    error: str | None = field(default=None, compare=False)


class InternalTaskQueue:
    """Thread-safe bounded task scheduler suitable for 16 GB RAM CPU hosts."""

    def __init__(self, *, max_workers: int = 4, max_queue_size: int = 128) -> None:
        self._lock = threading.RLock()
        self._max_workers = max(1, max_workers)
        self._max_queue_size = max(1, max_queue_size)
        self._pool = concurrent.futures.ThreadPoolExecutor(max_workers=self._max_workers)
        self._heap: list[QueuedTask] = []
        self._tasks: dict[str, QueuedTask] = {}
        self._idempotency_map: dict[str, str] = {}
        self._cancelled: set[str] = set()

    def submit(
        self,
        fn: Callable[[], Any],
        *,
        task_id: str | None = None,
        priority: int = 5,
        idempotency_key: str | None = None,
        max_retries: int = 1,
        timeout_s: float = 30.0,
    ) -> QueuedTask:
        tid = task_id or f"task_{uuid.uuid4().hex[:12]}"
        ikey = idempotency_key or tid
        with self._lock:
            if ikey in self._idempotency_map:
                existing_id = self._idempotency_map[ikey]
                return self._tasks[existing_id]
            active_count = sum(1 for t in self._tasks.values() if t.state in {"PENDING", "RUNNING"})
            if active_count >= self._max_queue_size:
                raise TaskQueueFullError(f"Task queue capacity ({self._max_queue_size}) reached.")

            qt = QueuedTask(
                sort_priority=-int(priority),
                created_at=time.monotonic(),
                task_id=tid,
                idempotency_key=ikey,
                fn=fn,
                max_retries=max(0, max_retries),
                timeout_s=max(0.05, timeout_s),
            )
            self._tasks[tid] = qt
            self._idempotency_map[ikey] = tid
            heapq.heappush(self._heap, qt)
            return qt

    def cancel(self, task_id: str) -> bool:
        with self._lock:
            self._cancelled.add(task_id)
            qt = self._tasks.get(task_id)
            if qt and qt.state == "PENDING":
                qt.state = "CANCELLED"
                return True
            return False

    def execute_task(self, task_id: str) -> QueuedTask:
        with self._lock:
            qt = self._tasks[task_id]
            if task_id in self._cancelled or qt.state == "CANCELLED":
                qt.state = "CANCELLED"
                return qt
            qt.state = "RUNNING"

        attempt = 0
        while True:
            if task_id in self._cancelled:
                qt.state = "CANCELLED"
                return qt
            fut = self._pool.submit(qt.fn)
            try:
                res = fut.result(timeout=qt.timeout_s)
                qt.result = res
                is_failed_result = (
                    hasattr(res, "success") and getattr(res, "success") is False
                )
                if not is_failed_result:
                    qt.state = "COMPLETED"
                    return qt

                meta = getattr(res, "metadata", None) or {}
                errs = getattr(res, "errors", None) or []
                qt.error = str(errs[0]) if errs else "Task returned success=False"
                if meta.get("retryable") is False:
                    qt.state = "FAILED"
                    return qt
            except concurrent.futures.TimeoutError:
                fut.cancel()
                qt.error = f"Task timed out after {qt.timeout_s}s"
            except Exception as exc:
                qt.error = str(exc)
                if getattr(exc, "retryable", True) is False:
                    qt.state = "FAILED"
                    return qt

            if attempt >= qt.max_retries:
                qt.state = "FAILED"
                return qt
            attempt += 1
            qt.retries = attempt
            time.sleep(min(0.5, 0.05 * (2 ** (attempt - 1))))

    def get_status(self, task_id: str) -> QueuedTask | None:
        with self._lock:
            return self._tasks.get(task_id)

    def shutdown(self) -> None:
        self._pool.shutdown(wait=False)
