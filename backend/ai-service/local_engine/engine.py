"""Central NEXUS Local Model Engine facade."""

from __future__ import annotations

import threading
import time
from typing import Any, Iterator

from local_engine.concurrency import ConcurrencyLimiter
from local_engine.config import LocalEngineConfig
from local_engine.exceptions import LocalEngineError
from local_engine.health import build_health
from local_engine.inference import LocalInferenceRunner
from local_engine.model_loader import LocalModelLoader
from local_engine.model_registry import LocalModelRegistry
from local_engine.resource_manager import ResourceManager
from local_engine.runtime import LlamaCppRuntime
from local_engine.schemas import (
    LocalEngineHealth,
    LocalGenerationRequest,
    LocalGenerationResponse,
    LocalModelSpec,
    LocalStreamChunk,
)
from local_engine.structured_output import extract_json_object


class LocalModelEngine:
    """Single reusable local inference interface for all NEXUS AI agents and routers."""

    def __init__(
        self,
        config: LocalEngineConfig | None = None,
        runtime: LlamaCppRuntime | None = None,
    ) -> None:
        self.config = config or LocalEngineConfig.from_env()
        self.runtime = runtime or LlamaCppRuntime()
        self.registry = LocalModelRegistry(self.config)
        self.resources = ResourceManager(self.config)
        self.limiter = ConcurrencyLimiter(self.config.max_concurrent_requests)
        self.loader = LocalModelLoader(self.config, self.registry, self.resources, self.runtime)
        self.runner = LocalInferenceRunner(self.config, self.loader, self.limiter, self.runtime)

    def list_installed_models(self) -> list[LocalModelSpec]:
        return self.registry.scan_installed(loaded_model_id=self.loader.loaded_model_id)

    def get_model_info(self, model_id: str) -> LocalModelSpec:
        spec, _ = self.registry.resolve_model_path(model_id)
        return LocalModelSpec(
            id=spec.id,
            name=spec.name,
            filename=spec.filename,
            format=spec.format,
            quantization=spec.quantization,
            version=spec.version,
            context_window=spec.context_window,
            estimated_ram_mb=spec.estimated_ram_mb,
            size_bytes=spec.size_bytes,
            installed=spec.installed,
            loaded=(self.loader.loaded_model_id == spec.id),
            capabilities=spec.capabilities,
        )

    def load_model(self, model_id: str = "auto") -> dict[str, Any]:
        spec, _, load_ms = self.loader.load_model(model_id)
        return {
            "loaded": True,
            "model_id": spec.id,
            "quantization": spec.quantization,
            "load_time_ms": load_ms,
        }

    def unload_model(self) -> dict[str, Any]:
        was_loaded = self.loader.unload_model()
        return {"unloaded": was_loaded}

    def get_health(self) -> LocalEngineHealth:
        return build_health(self.config, self.registry, self.loader, self.resources, self.limiter)

    def generate(
        self,
        messages: list[dict[str, str]],
        *,
        model_id: str = "auto",
        temperature: float = 0.4,
        max_tokens: int = 512,
        timeout_s: float | None = None,
    ) -> LocalGenerationResponse:
        return self.runner.run(
            LocalGenerationRequest(
                messages=messages,
                model_id=model_id,
                temperature=temperature,
                max_tokens=max_tokens,
                response_format="text",
                timeout_s=timeout_s,
            )
        )

    def generate_structured(
        self,
        messages: list[dict[str, str]],
        *,
        model_id: str = "auto",
        temperature: float = 0.2,
        max_tokens: int = 512,
        timeout_s: float | None = None,
        max_format_retries: int = 1,
    ) -> LocalGenerationResponse:
        attempt_msgs = list(messages)
        last_err: LocalEngineError | None = None
        for attempt in range(max_format_retries + 1):
            resp = self.runner.run(
                LocalGenerationRequest(
                    messages=attempt_msgs,
                    model_id=model_id,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    response_format="json",
                    timeout_s=timeout_s,
                )
            )
            try:
                resp.parsed_json = extract_json_object(resp.content)
                return resp
            except LocalEngineError as exc:
                last_err = exc
                if attempt >= max_format_retries:
                    break
                attempt_msgs = list(messages) + [
                    {"role": "assistant", "content": resp.content},
                    {"role": "user", "content": "Your previous output was not valid JSON. Return ONLY valid JSON."},
                ]
        assert last_err is not None
        raise last_err

    def stream(
        self,
        messages: list[dict[str, str]],
        *,
        model_id: str = "auto",
        temperature: float = 0.4,
        max_tokens: int = 512,
        timeout_s: float | None = None,
    ) -> Iterator[LocalStreamChunk]:
        return self.runner.stream(
            LocalGenerationRequest(
                messages=messages,
                model_id=model_id,
                temperature=temperature,
                max_tokens=max_tokens,
                response_format="text",
                timeout_s=timeout_s,
            )
        )

    def benchmark(self, model_id: str = "auto", prompt: str = "Reply with OK.") -> dict[str, Any]:
        snap_before = self.resources.get_snapshot()
        load_info = self.load_model(model_id)
        started = time.perf_counter()
        resp = self.generate(
            [{"role": "user", "content": prompt}],
            model_id=load_info["model_id"],
            temperature=0.0,
            max_tokens=64,
        )
        total_ms = round((time.perf_counter() - started) * 1000, 2)
        snap_after = self.resources.get_snapshot()
        return {
            "model_id": resp.model_id,
            "load_time_ms": load_info["load_time_ms"],
            "total_generation_ms": total_ms,
            "tokens_per_second": resp.tokens_per_second,
            "prompt_tokens": resp.prompt_tokens,
            "completion_tokens": resp.completion_tokens,
            "context_size": self.config.max_context,
            "memory_before_rss_mb": snap_before["process_rss_mb"],
            "memory_after_rss_mb": snap_after["process_rss_mb"],
            "cpu_percent": snap_after["cpu_percent"],
        }


_ENGINE_LOCK = threading.Lock()
_ENGINE_SINGLETON: LocalModelEngine | None = None


def get_local_engine() -> LocalModelEngine:
    global _ENGINE_SINGLETON
    with _ENGINE_LOCK:
        if _ENGINE_SINGLETON is None:
            _ENGINE_SINGLETON = LocalModelEngine()
        return _ENGINE_SINGLETON


def reset_local_engine() -> None:
    global _ENGINE_SINGLETON
    with _ENGINE_LOCK:
        if _ENGINE_SINGLETON is not None:
            _ENGINE_SINGLETON.unload_model()
        _ENGINE_SINGLETON = None
