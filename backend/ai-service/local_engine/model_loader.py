"""Thread-safe local model lifecycle loader and unloader."""

from __future__ import annotations

import gc
import threading
import time
from typing import Any

from local_engine.config import LocalEngineConfig
from local_engine.exceptions import LocalEngineError
from local_engine.model_registry import LocalModelRegistry
from local_engine.resource_manager import ResourceManager
from local_engine.runtime import LlamaCppRuntime
from local_engine.schemas import LocalModelSpec


class LocalModelLoader:
    """Manages loading, caching, and unloading one active GGUF model in RAM."""

    def __init__(
        self,
        config: LocalEngineConfig,
        registry: LocalModelRegistry,
        resources: ResourceManager,
        runtime: LlamaCppRuntime | None = None,
    ) -> None:
        self._config = config
        self._registry = registry
        self._resources = resources
        self._runtime = runtime or LlamaCppRuntime()
        self._lock = threading.RLock()
        self._loaded_spec: LocalModelSpec | None = None
        self._loaded_instance: Any = None
        self._load_time_ms: float | None = None

    @property
    def loaded_model_id(self) -> str | None:
        with self._lock:
            return self._loaded_spec.id if self._loaded_spec else None

    @property
    def load_time_ms(self) -> float | None:
        with self._lock:
            return self._load_time_ms

    def get_loaded(self) -> tuple[LocalModelSpec, Any]:
        with self._lock:
            if self._loaded_spec is None or self._loaded_instance is None:
                raise LocalEngineError(
                    "MODEL_NOT_LOADED",
                    "No local model is currently loaded into memory.",
                    status_code=503,
                )
            return self._loaded_spec, self._loaded_instance

    def load_model(self, model_id: str = "auto") -> tuple[LocalModelSpec, Any, float]:
        with self._lock:
            try:
                spec, path = self._registry.resolve_model_path(model_id)
            except LocalEngineError:
                raise

            if self._loaded_spec is not None and self._loaded_spec.id == spec.id and self._loaded_instance is not None:
                return self._loaded_spec, self._loaded_instance, self._load_time_ms or 0.0

            # Unload previous model first so 16 GB host does not hold two models simultaneously
            if self._loaded_instance is not None:
                self.unload_model()

            try:
                self._resources.ensure_memory_for_model(spec.estimated_ram_mb, model_id=spec.id)
            except LocalEngineError as mem_err:
                cleaned = (model_id or "").strip().lower()
                if mem_err.code == "MODEL_OUT_OF_MEMORY" and (not cleaned or cleaned in {"auto", "default", "nexus-local-llm"}):
                    # Try smaller fallback GGUF model if available
                    smaller = [
                        m for m in sorted(self._registry.scan_installed(), key=lambda s: s.size_bytes)
                        if m.id != spec.id
                    ]
                    fallback_loaded = None
                    for cand in smaller:
                        try:
                            self._resources.ensure_memory_for_model(cand.estimated_ram_mb, model_id=cand.id)
                            spec, path = self._registry.resolve_model_path(cand.id)
                            fallback_loaded = spec
                            break
                        except LocalEngineError:
                            continue
                    if fallback_loaded is None:
                        raise
                else:
                    raise
            started = time.perf_counter()
            instance = self._runtime.load(
                path,
                n_ctx=min(self._config.max_context, spec.context_window),
                n_threads=self._config.inference_threads,
            )
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            self._loaded_spec = LocalModelSpec(
                id=spec.id,
                name=spec.name,
                filename=spec.filename,
                format=spec.format,
                quantization=spec.quantization,
                version=spec.version,
                context_window=spec.context_window,
                estimated_ram_mb=spec.estimated_ram_mb,
                size_bytes=spec.size_bytes,
                installed=True,
                loaded=True,
                capabilities=spec.capabilities,
            )
            self._loaded_instance = instance
            self._load_time_ms = elapsed_ms
            return self._loaded_spec, self._loaded_instance, elapsed_ms

    def unload_model(self) -> bool:
        with self._lock:
            if self._loaded_instance is None:
                return False
            self._loaded_instance = None
            self._loaded_spec = None
            self._load_time_ms = None
            gc.collect()
            return True
