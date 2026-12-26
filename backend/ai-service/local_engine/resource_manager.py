"""System CPU & memory monitoring and resource guardrails."""

from __future__ import annotations

import psutil

from local_engine.config import LocalEngineConfig
from local_engine.exceptions import LocalEngineError


class ResourceManager:
    """Enforces memory budgets and monitors CPU/RAM without exhausting the host."""

    def __init__(self, config: LocalEngineConfig) -> None:
        self._config = config

    def get_snapshot(self) -> dict[str, float | int]:
        vm = psutil.virtual_memory()
        proc = psutil.Process()
        return {
            "cpu_percent": float(psutil.cpu_percent(interval=None)),
            "memory_total_mb": round(vm.total / (1024 * 1024), 1),
            "memory_available_mb": round(vm.available / (1024 * 1024), 1),
            "memory_used_percent": float(vm.percent),
            "process_rss_mb": round(proc.memory_info().rss / (1024 * 1024), 1),
            "configured_limit_mb": self._config.max_memory_mb,
            "configured_threads": self._config.inference_threads,
        }

    def ensure_memory_for_model(self, required_mb: int, model_id: str = "") -> None:
        snap = self.get_snapshot()
        available_mb = float(snap["memory_available_mb"])
        if required_mb > self._config.max_memory_mb:
            raise LocalEngineError(
                "MODEL_OUT_OF_MEMORY",
                f"Model '{model_id}' requires ~{required_mb} MB which exceeds NEXUS_LOCAL_MAX_MEMORY_MB ({self._config.max_memory_mb} MB).",
                status_code=507,
                model_id=model_id,
            )
        # Keep at least 512 MB headroom for OS, Postgres, Redis, Qdrant, and Next.js
        if available_mb < max(512.0, required_mb * 0.85):
            raise LocalEngineError(
                "MODEL_OUT_OF_MEMORY",
                f"Insufficient free RAM ({available_mb:.0f} MB available) to load '{model_id}' (~{required_mb} MB needed).",
                status_code=507,
                model_id=model_id,
            )
