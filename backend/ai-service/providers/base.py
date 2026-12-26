"""Base provider interface, normalized request/response types, and error normalization."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Iterator, Literal

ErrorReason = Literal[
    "missing_credentials",
    "auth_error",
    "rate_limit",
    "invalid_model",
    "bad_request",
    "timeout",
    "connection",
    "server_error",
    "unknown",
]


class ProviderError(Exception):
    """Normalized exception across all LLM and embedding providers."""

    def __init__(
        self,
        status_code: int,
        message: str,
        *,
        provider: str = "unknown",
        model: str = "",
        reason: ErrorReason | None = None,
        retryable: bool | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.message = message
        self.provider = provider
        self.model = model
        lowered = message.lower()

        if reason is not None:
            self.reason = reason
        elif status_code in (401, 403) and any(
            k in lowered for k in ("credit", "balance", "quota", "billing")
        ):
            self.reason = "rate_limit"
        elif status_code in (401, 403) or "api key" in lowered or "unauthorized" in lowered:
            self.reason = "auth_error"
        elif status_code == 429 or any(k in lowered for k in ("rate limit", "quota", "too many")):
            self.reason = "rate_limit"
        elif status_code == 404 or "unknown model" in lowered or "model not found" in lowered:
            self.reason = "invalid_model"
        elif status_code in (408, 504) or "timeout" in lowered or "timed out" in lowered:
            self.reason = "timeout"
        elif status_code == 503 or "connection" in lowered or "refused" in lowered or "offline" in lowered:
            self.reason = "connection"
        elif status_code >= 500:
            self.reason = "server_error"
        elif 400 <= status_code < 500:
            self.reason = "bad_request"
        else:
            self.reason = "unknown"

        if retryable is not None:
            self.retryable = retryable
        else:
            self.retryable = self.reason in {
                "rate_limit",
                "timeout",
                "connection",
                "server_error",
                "auth_error",
            }


@dataclass
class ChatRequestPayload:
    messages: list[dict[str, str]]
    model: str = "auto"
    temperature: float = 0.4
    max_tokens: int = 4096
    response_format: Literal["text", "json"] = "text"
    task_type: str = "general"
    timeout_s: float | None = None


@dataclass
class ProviderResponse:
    content: str
    model: str
    provider: str
    api_model: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: float = 0.0
    fell_back: bool = False
    finish_reason: str = "stop"
    parsed_json: dict[str, Any] | list[Any] | None = None


@dataclass
class StreamChunk:
    type: Literal["delta", "done", "error"]
    content: str = ""
    model: str = ""
    provider: str = ""
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    cost_usd: float = 0.0
    fell_back: bool = False
    error: str = ""


@dataclass
class EmbeddingResult:
    embeddings: list[list[float]]
    model: str
    provider: str
    dimensions: int
    total_tokens: int = 0
    cost_usd: float = 0.0
    latency_ms: float = 0.0


@dataclass
class ProviderHealth:
    id: str
    name: str
    configured: bool
    available: bool
    status: Literal["healthy", "degraded", "unconfigured", "unavailable"]
    base_url: str
    models: list[str] = field(default_factory=list)
    latency_ms: float | None = None
    error: str | None = None
    reachable: bool = False
    default_model: str = ""
    last_checked_at: str | None = None
    last_error_category: str | None = None


class BaseLLMProvider(ABC):
    """Unified interface every provider adapter implements."""

    id: str
    name: str

    @abstractmethod
    def is_available(self, check_live: bool = False) -> bool:
        """Return True only if provider credentials/runtime and config are verified."""

    @abstractmethod
    def health_check(self, check_live: bool = False) -> ProviderHealth:
        """Return sanitized availability and dependency health without exposing secrets."""

    @abstractmethod
    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        """Execute non-streaming completion request."""

    @abstractmethod
    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        """Yield streaming delta and final usage chunks."""

    def embed(self, texts: list[str], api_model: str) -> EmbeddingResult:
        """Generate dense embedding vectors if supported by the adapter."""
        raise ProviderError(
            501,
            f"Provider '{self.id}' does not support text embeddings.",
            provider=self.id,
            model=api_model,
            reason="bad_request",
            retryable=True,
        )
