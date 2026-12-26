"""Bounded concurrency gate for local CPU inference."""

from __future__ import annotations

import threading
from contextlib import contextmanager
from typing import Iterator

from local_engine.exceptions import LocalEngineError


class ConcurrencyLimiter:
    """Prevents simultaneous local LLM generations from exhausting CPU/RAM."""

    def __init__(self, max_concurrent: int = 1) -> None:
        self._max_concurrent = max(1, max_concurrent)
        self._semaphore = threading.BoundedSemaphore(self._max_concurrent)
        self._lock = threading.Lock()
        self._active = 0

    @property
    def active_requests(self) -> int:
        with self._lock:
            return self._active

    @property
    def max_concurrent(self) -> int:
        return self._max_concurrent

    @contextmanager
    def acquire(self, timeout_s: float = 15.0) -> Iterator[None]:
        acquired = self._semaphore.acquire(timeout=max(0.01, timeout_s))
        if not acquired:
            raise LocalEngineError(
                "CONCURRENT_LIMIT_REACHED",
                f"Local inference concurrency limit ({self._max_concurrent}) reached; try again shortly.",
                status_code=429,
            )
        with self._lock:
            self._active += 1
        try:
            yield
        finally:
            with self._lock:
                self._active = max(0, self._active - 1)
            self._semaphore.release()
