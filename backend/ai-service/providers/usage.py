"""Thread-safe token usage and cost tracker across providers and models."""

from __future__ import annotations

import threading
from collections import deque
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any


@dataclass
class UsageEvent:
    timestamp: str
    provider: str
    model: str
    task_type: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    cost_usd: float
    latency_ms: float
    success: bool
    error: str | None = None


class UsageTracker:
    def __init__(self, max_records: int = 5000) -> None:
        self._lock = threading.Lock()
        self._records: deque[UsageEvent] = deque(maxlen=max_records)

    def record(
        self,
        *,
        provider: str,
        model: str,
        task_type: str,
        prompt_tokens: int,
        completion_tokens: int,
        total_tokens: int,
        cost_usd: float,
        latency_ms: float,
        success: bool,
        error: str | None = None,
    ) -> None:
        entry = UsageEvent(
            timestamp=datetime.now(timezone.utc).isoformat(),
            provider=provider,
            model=model,
            task_type=task_type,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            cost_usd=round(cost_usd, 6),
            latency_ms=round(latency_ms, 2),
            success=success,
            error=error,
        )
        with self._lock:
            self._records.append(entry)

    def get_summary(self) -> dict[str, Any]:
        with self._lock:
            records = list(self._records)

        by_provider: dict[str, dict[str, Any]] = {}
        totals = {
            "requests": 0,
            "success_count": 0,
            "failure_count": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "total_tokens": 0,
            "cost_usd": 0.0,
        }

        for r in records:
            totals["requests"] += 1
            if r.success:
                totals["success_count"] += 1
            else:
                totals["failure_count"] += 1
            totals["prompt_tokens"] += r.prompt_tokens
            totals["completion_tokens"] += r.completion_tokens
            totals["total_tokens"] += r.total_tokens
            totals["cost_usd"] = round(totals["cost_usd"] + r.cost_usd, 6)

            bucket = by_provider.setdefault(
                r.provider,
                {
                    "provider": r.provider,
                    "requests": 0,
                    "success_count": 0,
                    "failure_count": 0,
                    "prompt_tokens": 0,
                    "completion_tokens": 0,
                    "total_tokens": 0,
                    "cost_usd": 0.0,
                    "avg_latency_ms": 0.0,
                    "_latency_sum": 0.0,
                },
            )
            bucket["requests"] += 1
            if r.success:
                bucket["success_count"] += 1
            else:
                bucket["failure_count"] += 1
            bucket["prompt_tokens"] += r.prompt_tokens
            bucket["completion_tokens"] += r.completion_tokens
            bucket["total_tokens"] += r.total_tokens
            bucket["cost_usd"] = round(bucket["cost_usd"] + r.cost_usd, 6)
            bucket["_latency_sum"] += r.latency_ms

        providers_list: list[dict[str, Any]] = []
        for b in by_provider.values():
            reqs = max(1, b["requests"])
            b["avg_latency_ms"] = round(b.pop("_latency_sum") / reqs, 2)
            providers_list.append(b)

        return {
            "totals": totals,
            "by_provider": sorted(providers_list, key=lambda x: x["requests"], reverse=True),
            "recent": [asdict(r) for r in records[-25:][::-1]],
        }

    def clear(self) -> None:
        with self._lock:
            self._records.clear()


_tracker = UsageTracker()


def get_usage_tracker() -> UsageTracker:
    return _tracker
