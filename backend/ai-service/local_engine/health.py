"""Health and resource diagnostics for NEXUS Local Model Engine."""

from __future__ import annotations

from dataclasses import asdict
from datetime import datetime, timezone

from local_engine.concurrency import ConcurrencyLimiter
from local_engine.config import LocalEngineConfig
from local_engine.model_loader import LocalModelLoader
from local_engine.model_registry import LocalModelRegistry
from local_engine.resource_manager import ResourceManager
from local_engine.runtime import is_llama_cpp_installed
from local_engine.schemas import LocalEngineHealth


def build_health(
    config: LocalEngineConfig,
    registry: LocalModelRegistry,
    loader: LocalModelLoader,
    resources: ResourceManager,
    limiter: ConcurrencyLimiter,
) -> LocalEngineHealth:
    snap = resources.get_snapshot()
    runtime_ok = is_llama_cpp_installed()
    loaded_id = loader.loaded_model_id
    installed = registry.scan_installed(loaded_model_id=loaded_id)
    models_dir_exists = config.models_dir.exists() and (config.models_dir / "llm").exists()

    if not installed:
        status = "unavailable"
        error_code = "MODEL_NOT_INSTALLED"
        message = "No .gguf models found in models/llm/. See MODEL_SETUP.md to install a local model."
    elif not runtime_ok:
        status = "degraded"
        error_code = "MODEL_LOAD_FAILED"
        message = "Local .gguf model(s) detected, but llama-cpp-python runtime is not installed."
    else:
        status = "healthy"
        error_code = None
        message = (
            f"Loaded model '{loaded_id}'"
            if loaded_id
            else f"{len(installed)} local model(s) installed and ready to load"
        )

    return LocalEngineHealth(
        status=status,
        error_code=error_code,
        message=message,
        runtime_installed=runtime_ok,
        runtime_name="llama-cpp-python",
        models_dir_exists=models_dir_exists,
        installed_models_count=len(installed),
        loaded_model_id=loaded_id,
        cpu_percent=float(snap["cpu_percent"]),
        memory_available_mb=float(snap["memory_available_mb"]),
        memory_limit_mb=config.max_memory_mb,
        max_concurrent_requests=limiter.max_concurrent,
        active_requests=limiter.active_requests,
        checked_at=datetime.now(timezone.utc).isoformat(),
        models=[
            {
                "id": m.id,
                "name": m.name,
                "format": m.format,
                "quantization": m.quantization,
                "version": m.version,
                "context_window": m.context_window,
                "estimated_ram_mb": m.estimated_ram_mb,
                "size_mb": round(m.size_bytes / (1024 * 1024), 1),
                "installed": m.installed,
                "loaded": m.loaded,
                "capabilities": list(m.capabilities),
            }
            for m in installed
        ],
    )


def sanitize_health_dict(health: LocalEngineHealth) -> dict:
    """Return safe diagnostics without exposing server filesystem paths."""
    return asdict(health)
