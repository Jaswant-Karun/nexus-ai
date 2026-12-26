"""Server-side configuration for NEXUS Local Model Engine (CPU-first defaults)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from local_engine.exceptions import LocalEngineError


def _parse_positive_int(env_name: str, default: int) -> int:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
        if val <= 0:
            raise ValueError("must be > 0")
        return val
    except ValueError as exc:
        raise LocalEngineError(
            "INVALID_MODEL_CONFIGURATION",
            f"Invalid integer configuration for {env_name}: {raw!r}",
            status_code=400,
        ) from exc


def _parse_positive_float(env_name: str, default: float) -> float:
    raw = os.getenv(env_name, "").strip()
    if not raw:
        return default
    try:
        val = float(raw)
        if val <= 0:
            raise ValueError("must be > 0")
        return val
    except ValueError as exc:
        raise LocalEngineError(
            "INVALID_MODEL_CONFIGURATION",
            f"Invalid float configuration for {env_name}: {raw!r}",
            status_code=400,
        ) from exc


@dataclass(frozen=True)
class LocalEngineConfig:
    models_dir: Path
    default_model: str
    inference_threads: int
    max_memory_mb: int
    max_context: int
    max_concurrent_requests: int
    inference_timeout_s: float

    @classmethod
    def from_env(cls) -> "LocalEngineConfig":
        repo_root = Path(__file__).resolve().parents[3]
        raw_dir = os.getenv("NEXUS_LOCAL_MODELS_DIR", "").strip()
        models_dir = Path(raw_dir) if raw_dir else (repo_root / "models")
        if not models_dir.is_absolute():
            models_dir = (repo_root / models_dir).resolve()
        else:
            models_dir = models_dir.resolve()

        default_model = (
            os.getenv("NEXUS_DEFAULT_MODEL", "").strip()
            or os.getenv("NEXUS_DEFAULT_LOCAL_MODEL", "").strip()
        )
        return cls(
            models_dir=models_dir,
            default_model=default_model,
            inference_threads=_parse_positive_int("NEXUS_LOCAL_INFERENCE_THREADS", 4),
            max_memory_mb=_parse_positive_int("NEXUS_LOCAL_MAX_MEMORY_MB", 4096),
            max_context=_parse_positive_int("NEXUS_LOCAL_MAX_CONTEXT", 2048),
            max_concurrent_requests=_parse_positive_int("NEXUS_LOCAL_MAX_CONCURRENT_REQUESTS", 1),
            inference_timeout_s=_parse_positive_float("NEXUS_LOCAL_INFERENCE_TIMEOUT_S", 60.0),
        )
