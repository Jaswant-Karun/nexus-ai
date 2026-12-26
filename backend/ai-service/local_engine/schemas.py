"""Schemas and typed contracts for NEXUS Local Model Engine."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal


@dataclass(frozen=True)
class LocalModelSpec:
    id: str
    name: str
    filename: str
    format: Literal["gguf", "onnx"]
    quantization: str
    version: str
    context_window: int
    estimated_ram_mb: int
    size_bytes: int
    installed: bool
    loaded: bool = False
    capabilities: tuple[str, ...] = ("chat", "reasoning", "json")


@dataclass
class LocalGenerationRequest:
    messages: list[dict[str, str]]
    model_id: str = "auto"
    temperature: float = 0.4
    max_tokens: int = 512
    response_format: Literal["text", "json"] = "text"
    timeout_s: float | None = None


@dataclass
class LocalGenerationResponse:
    content: str
    model_id: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    latency_ms: float
    tokens_per_second: float = 0.0
    finish_reason: str = "stop"
    parsed_json: dict[str, Any] | list[Any] | None = None


@dataclass
class LocalStreamChunk:
    type: Literal["delta", "done", "error"]
    content: str = ""
    model_id: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    error: str = ""


@dataclass
class LocalEngineHealth:
    status: Literal["healthy", "degraded", "unavailable"]
    error_code: str | None
    message: str
    runtime_installed: bool
    runtime_name: str
    models_dir_exists: bool
    installed_models_count: int
    loaded_model_id: str | None
    cpu_percent: float
    memory_available_mb: float
    memory_limit_mb: int
    max_concurrent_requests: int
    active_requests: int
    checked_at: str
    models: list[dict[str, Any]] = field(default_factory=list)
