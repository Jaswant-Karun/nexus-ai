"""Local Model Engine adapter bridging LLMGateway to backend/ai-service/local_engine."""

from __future__ import annotations

from typing import Iterator

from local_engine.engine import get_local_engine
from local_engine.exceptions import LocalEngineError
from providers.base import (
    BaseLLMProvider,
    ChatRequestPayload,
    EmbeddingResult,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
)


def _map_local_error(exc: LocalEngineError, model: str) -> ProviderError:
    reason_map = {
        "MODEL_NOT_INSTALLED": "missing_credentials",
        "MODEL_NOT_FOUND": "invalid_model",
        "MODEL_LOAD_FAILED": "connection",
        "MODEL_OUT_OF_MEMORY": "server_error",
        "MODEL_NOT_LOADED": "connection",
        "INFERENCE_TIMEOUT": "timeout",
        "INFERENCE_FAILED": "server_error",
        "INVALID_MODEL_CONFIGURATION": "bad_request",
        "CONCURRENT_LIMIT_REACHED": "rate_limit",
    }
    return ProviderError(
        exc.status_code,
        f"{exc.code}: {exc.message}",
        provider="nexus-local",
        model=exc.model_id or model,
        reason=reason_map.get(exc.code, "server_error"),  # type: ignore[arg-type]
        retryable=exc.code in {"CONCURRENT_LIMIT_REACHED", "INFERENCE_TIMEOUT"},
    )


class NexusLocalAdapter(BaseLLMProvider):
    """Internal Local Model Engine adapter backed by local_engine.LocalModelEngine."""

    id = "nexus-local"
    name = "NEXUS Local Model Engine"

    def is_available(self, check_live: bool = False) -> bool:
        health = get_local_engine().get_health()
        return health.status == "healthy"

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        h = get_local_engine().get_health()
        model_ids = [m["id"] for m in h.models] or ["nexus-local-llm"]
        return ProviderHealth(
            id=self.id,
            name=self.name,
            configured=h.models_dir_exists,
            available=(h.status == "healthy"),
            status=h.status,
            base_url="local://nexus-engine",
            models=model_ids,
            error=h.message if h.status != "healthy" else None,
            reachable=(h.status == "healthy"),
            default_model=h.loaded_model_id or (model_ids[0] if model_ids else "nexus-local-llm"),
            last_checked_at=h.checked_at,
            last_error_category=h.error_code.lower() if h.error_code else None,
        )

    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        engine = get_local_engine()
        try:
            if req.response_format == "json":
                res = engine.generate_structured(
                    req.messages,
                    model_id=api_model or req.model,
                    temperature=req.temperature,
                    max_tokens=req.max_tokens,
                    timeout_s=req.timeout_s,
                )
            else:
                res = engine.generate(
                    req.messages,
                    model_id=api_model or req.model,
                    temperature=req.temperature,
                    max_tokens=req.max_tokens,
                    timeout_s=req.timeout_s,
                )
        except LocalEngineError as exc:
            raise _map_local_error(exc, api_model) from exc

        return ProviderResponse(
            content=res.content,
            model=res.model_id,
            provider=self.id,
            api_model=res.model_id,
            prompt_tokens=res.prompt_tokens,
            completion_tokens=res.completion_tokens,
            total_tokens=res.total_tokens,
            cost_usd=0.0,
            latency_ms=res.latency_ms,
            finish_reason=res.finish_reason,
            parsed_json=res.parsed_json,
        )

    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        engine = get_local_engine()
        try:
            for chunk in engine.stream(
                req.messages,
                model_id=api_model or req.model,
                temperature=req.temperature,
                max_tokens=req.max_tokens,
                timeout_s=req.timeout_s,
            ):
                yield StreamChunk(
                    type=chunk.type,
                    content=chunk.content,
                    model=chunk.model_id,
                    provider=self.id,
                    prompt_tokens=chunk.prompt_tokens,
                    completion_tokens=chunk.completion_tokens,
                    total_tokens=chunk.total_tokens,
                    cost_usd=0.0,
                    error=chunk.error,
                )
        except LocalEngineError as exc:
            raise _map_local_error(exc, api_model) from exc

    def embed(self, texts: list[str], api_model: str) -> EmbeddingResult:
        raise ProviderError(
            503,
            "LOCAL_MODEL_NOT_AVAILABLE: Local embedding pipeline is implemented in Milestone 7.",
            provider=self.id,
            model=api_model,
            reason="connection",
            retryable=False,
        )


def create_provider_adapters() -> dict[str, BaseLLMProvider]:
    return {
        "nexus-local": NexusLocalAdapter(),
    }
