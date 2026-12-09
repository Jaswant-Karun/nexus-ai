"""Unified LLM Gateway orchestrating routing, retries, fallbacks, JSON extraction, and usage tracking."""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any, Iterator

from providers.adapters import create_provider_adapters
from providers.base import (
    BaseLLMProvider,
    ChatRequestPayload,
    EmbeddingResult,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
)
from providers.registry import (
    ModelDefinition,
    get_configured_priority,
    get_model_definition,
    list_models,
    resolve_task_route,
)
from providers.usage import get_usage_tracker


def _estimate_cost(model_def: ModelDefinition, prompt_tokens: int, completion_tokens: int) -> float:
    return (prompt_tokens * model_def.cost_per_1k_in + completion_tokens * model_def.cost_per_1k_out) / 1000.0


def _parse_json_content(raw: str) -> dict[str, Any] | list[Any]:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return json.loads(text)


class LLMGateway:
    def __init__(self) -> None:
        self._adapters: dict[str, BaseLLMProvider] = create_provider_adapters()

    def get_adapter(self, provider_id: str) -> BaseLLMProvider:
        if provider_id not in self._adapters:
            raise ProviderError(
                400,
                f"Unknown AI provider '{provider_id}'.",
                provider=provider_id,
                reason="invalid_model",
                retryable=False,
            )
        return self._adapters[provider_id]

    def available_providers(self, check_live: bool = False) -> set[str]:
        return {pid for pid, adapter in self._adapters.items() if adapter.is_available(check_live=check_live)}

    def get_provider_health(self, check_live: bool = False) -> list[ProviderHealth]:
        ordered: list[ProviderHealth] = []
        for pid in get_configured_priority():
            if pid in self._adapters:
                ordered.append(self._adapters[pid].health_check(check_live=check_live))
        return ordered

    def list_verified_models(self, include_embeddings: bool = True, check_live: bool = False) -> list[dict[str, Any]]:
        available = self.available_providers(check_live=check_live)
        rows: list[dict[str, Any]] = []
        for m in list_models(include_embeddings=include_embeddings):
            rows.append(
                {
                    "id": m.id,
                    "name": m.name,
                    "provider": m.provider,
                    "api_model": m.api_model,
                    "context_window": m.context_window,
                    "cost_per_1k_in": m.cost_per_1k_in,
                    "cost_per_1k_out": m.cost_per_1k_out,
                    "capabilities": list(m.capabilities),
                    "tier": m.tier,
                    "supports_json": m.supports_json,
                    "supports_streaming": m.supports_streaming,
                    "supports_embeddings": m.supports_embeddings,
                    "available": m.provider in available,
                }
            )
        return rows

    def _build_chain(
        self,
        *,
        requested_model: str,
        task_type: str,
        provider_override: str | None = None,
        include_embeddings: bool = False,
    ) -> list[ModelDefinition]:
        available = self.available_providers()
        if provider_override:
            pid = provider_override.strip().lower()
            adapter = self.get_adapter(pid)
            if not adapter.is_available(check_live=pid == "ollama"):
                raise ProviderError(
                    503,
                    f"Requested provider '{pid}' is not configured or unavailable.",
                    provider=pid,
                    reason="missing_credentials",
                    retryable=False,
                )
            matching = [
                m
                for m in list_models(include_embeddings=include_embeddings)
                if m.provider == pid and (m.supports_embeddings if include_embeddings else not m.supports_embeddings)
            ]
            requested_def = get_model_definition(requested_model)
            if requested_def and requested_def.provider == pid:
                return [requested_def] + [m for m in matching if m.id != requested_def.id]
            if not matching:
                raise ProviderError(400, f"No models registered for provider '{pid}'.", provider=pid, reason="invalid_model", retryable=False)
            return matching

        if requested_model and requested_model.strip().lower() != "auto":
            model_def = get_model_definition(requested_model)
            if model_def is None:
                raise ProviderError(
                    400,
                    f"Unknown or unsupported model '{requested_model}'. Use 'auto' or a registered model id.",
                    model=requested_model,
                    reason="invalid_model",
                    retryable=False,
                )
            chain: list[ModelDefinition] = []
            if model_def.provider in available:
                chain.append(model_def)
            else:
                # If requested provider isn't configured, fall back cleanly only if auto-fallback is enabled
                if os.getenv("AI_STRICT_MODEL_SELECTION", "").lower() in ("1", "true"):
                    raise ProviderError(
                        503,
                        f"Provider '{model_def.provider}' for model '{model_def.id}' is not configured.",
                        provider=model_def.provider,
                        model=model_def.id,
                        reason="missing_credentials",
                        retryable=False,
                    )

            route = resolve_task_route(task_type, available, include_embeddings=include_embeddings)
            for fallback_id in route.model_chain:
                fb_def = get_model_definition(fallback_id)
                if fb_def and fb_def not in chain:
                    chain.append(fb_def)
            if not chain:
                raise ProviderError(
                    503,
                    f"No configured AI providers available for model '{requested_model}'.",
                    provider=model_def.provider,
                    model=model_def.id,
                    reason="missing_credentials",
                )
            return chain

        route = resolve_task_route(task_type, available, include_embeddings=include_embeddings)
        resolved = [m for mid in route.model_chain if (m := get_model_definition(mid)) is not None]
        if not resolved:
            raise ProviderError(
                503,
                "No AI providers are configured or reachable. Configure GOOGLE_AI_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY, or start Ollama.",
                provider="none",
                reason="missing_credentials",
            )
        return resolved

    def chat(
        self,
        req: ChatRequestPayload,
        *,
        provider: str | None = None,
        max_attempts_per_provider: int = 2,
    ) -> ProviderResponse:
        chain = self._build_chain(
            requested_model=req.model,
            task_type=req.task_type,
            provider_override=provider,
            include_embeddings=False,
        )
        tracker = get_usage_tracker()
        last_error: ProviderError | None = None

        for idx, model_def in enumerate(chain):
            adapter = self.get_adapter(model_def.provider)
            fell_back = idx > 0 or (
                req.model.strip().lower() not in ("", "auto")
                and model_def.id != req.model
                and model_def.api_model != req.model
            )

            for retry_idx in range(max_attempts_per_provider):
                started = time.perf_counter()
                try:
                    resp = adapter.chat(req, model_def.api_model)
                    cost = _estimate_cost(model_def, resp.prompt_tokens, resp.completion_tokens)
                    resp.cost_usd = round(cost, 6)
                    resp.model = model_def.id
                    resp.fell_back = fell_back
                    tracker.record(
                        provider=model_def.provider,
                        model=model_def.id,
                        task_type=req.task_type,
                        prompt_tokens=resp.prompt_tokens,
                        completion_tokens=resp.completion_tokens,
                        total_tokens=resp.total_tokens,
                        cost_usd=cost,
                        latency_ms=resp.latency_ms,
                        success=True,
                    )
                    return resp
                except ProviderError as exc:
                    elapsed = round((time.perf_counter() - started) * 1000, 2)
                    last_error = exc
                    tracker.record(
                        provider=model_def.provider,
                        model=model_def.id,
                        task_type=req.task_type,
                        prompt_tokens=0,
                        completion_tokens=0,
                        total_tokens=0,
                        cost_usd=0.0,
                        latency_ms=elapsed,
                        success=False,
                        error=exc.message,
                    )
                    if not exc.retryable:
                        raise
                    if exc.reason in {"rate_limit", "server_error", "timeout"} and retry_idx + 1 < max_attempts_per_provider:
                        time.sleep(0.15 * (2**retry_idx))
                        continue
                    break

        raise last_error or ProviderError(503, "All configured AI providers failed.")

    def chat_json(
        self,
        req: ChatRequestPayload,
        *,
        provider: str | None = None,
    ) -> tuple[dict[str, Any] | list[Any], ProviderResponse]:
        json_req = ChatRequestPayload(
            messages=req.messages,
            model=req.model,
            temperature=req.temperature,
            max_tokens=req.max_tokens,
            response_format="json",
            task_type=req.task_type,
            timeout_s=req.timeout_s,
        )
        resp = self.chat(json_req, provider=provider)
        try:
            parsed = _parse_json_content(resp.content)
        except json.JSONDecodeError as exc:
            raise ProviderError(
                502,
                f"Provider '{resp.provider}' returned invalid JSON output: {exc}",
                provider=resp.provider,
                model=resp.model,
                reason="server_error",
                retryable=False,
            ) from exc
        resp.parsed_json = parsed
        return parsed, resp

    def stream(
        self,
        req: ChatRequestPayload,
        *,
        provider: str | None = None,
    ) -> Iterator[StreamChunk]:
        chain = self._build_chain(
            requested_model=req.model,
            task_type=req.task_type,
            provider_override=provider,
            include_embeddings=False,
        )
        tracker = get_usage_tracker()
        emitted_delta = False
        last_error: ProviderError | None = None

        for idx, model_def in enumerate(chain):
            adapter = self.get_adapter(model_def.provider)
            fell_back = idx > 0
            started = time.perf_counter()
            try:
                for chunk in adapter.stream(req, model_def.api_model):
                    if chunk.type == "delta" and chunk.content:
                        emitted_delta = True
                        chunk.model = model_def.id
                        yield chunk
                    elif chunk.type == "done":
                        cost = _estimate_cost(model_def, chunk.prompt_tokens, chunk.completion_tokens)
                        latency_ms = round((time.perf_counter() - started) * 1000, 2)
                        tracker.record(
                            provider=model_def.provider,
                            model=model_def.id,
                            task_type=req.task_type,
                            prompt_tokens=chunk.prompt_tokens,
                            completion_tokens=chunk.completion_tokens,
                            total_tokens=chunk.total_tokens,
                            cost_usd=cost,
                            latency_ms=latency_ms,
                            success=True,
                        )
                        chunk.model = model_def.id
                        chunk.provider = model_def.provider
                        chunk.cost_usd = round(cost, 6)
                        chunk.fell_back = fell_back
                        yield chunk
                        return
                return
            except ProviderError as exc:
                last_error = exc
                tracker.record(
                    provider=model_def.provider,
                    model=model_def.id,
                    task_type=req.task_type,
                    prompt_tokens=0,
                    completion_tokens=0,
                    total_tokens=0,
                    cost_usd=0.0,
                    latency_ms=round((time.perf_counter() - started) * 1000, 2),
                    success=False,
                    error=exc.message,
                )
                if emitted_delta or not exc.retryable:
                    yield StreamChunk(type="error", model=model_def.id, provider=model_def.provider, error=exc.message)
                    return
                continue

        err_msg = last_error.message if last_error else "All AI providers failed during streaming."
        yield StreamChunk(type="error", error=err_msg)

    def embed(
        self,
        texts: list[str],
        *,
        model: str = "auto",
        provider: str | None = None,
    ) -> EmbeddingResult:
        if not texts:
            return EmbeddingResult(embeddings=[], model="none", provider="none", dimensions=0)

        chain = self._build_chain(
            requested_model=model,
            task_type="embedding",
            provider_override=provider,
            include_embeddings=True,
        )
        tracker = get_usage_tracker()
        last_error: ProviderError | None = None

        for model_def in chain:
            adapter = self.get_adapter(model_def.provider)
            started = time.perf_counter()
            try:
                res = adapter.embed(texts, model_def.api_model)
                cost = (res.total_tokens * model_def.cost_per_1k_in) / 1000.0
                res.cost_usd = round(cost, 6)
                res.model = model_def.id
                tracker.record(
                    provider=model_def.provider,
                    model=model_def.id,
                    task_type="embedding",
                    prompt_tokens=res.total_tokens,
                    completion_tokens=0,
                    total_tokens=res.total_tokens,
                    cost_usd=cost,
                    latency_ms=res.latency_ms,
                    success=True,
                )
                return res
            except ProviderError as exc:
                last_error = exc
                tracker.record(
                    provider=model_def.provider,
                    model=model_def.id,
                    task_type="embedding",
                    prompt_tokens=0,
                    completion_tokens=0,
                    total_tokens=0,
                    cost_usd=0.0,
                    latency_ms=round((time.perf_counter() - started) * 1000, 2),
                    success=False,
                    error=exc.message,
                )
                if not exc.retryable:
                    raise
                continue

        raise last_error or ProviderError(503, "All embedding providers failed.")


_gateway = LLMGateway()


def get_gateway() -> LLMGateway:
    return _gateway


def complete(
    messages: list[dict[str, str]],
    *,
    model: str = "auto",
    temperature: float = 0.4,
    max_tokens: int = 4096,
    task_type: str = "general",
    provider: str | None = None,
    timeout_s: float | None = None,
) -> ProviderResponse:
    return _gateway.chat(
        ChatRequestPayload(
            messages=messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format="text",
            task_type=task_type,
            timeout_s=timeout_s,
        ),
        provider=provider,
    )


def complete_json(
    messages: list[dict[str, str]],
    *,
    model: str = "auto",
    temperature: float = 0.2,
    max_tokens: int = 4096,
    task_type: str = "general",
    provider: str | None = None,
    timeout_s: float | None = None,
) -> tuple[dict[str, Any] | list[Any], ProviderResponse]:
    return _gateway.chat_json(
        ChatRequestPayload(
            messages=messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format="json",
            task_type=task_type,
            timeout_s=timeout_s,
        ),
        provider=provider,
    )


def stream_complete(
    messages: list[dict[str, str]],
    *,
    model: str = "auto",
    temperature: float = 0.4,
    max_tokens: int = 4096,
    task_type: str = "general",
    provider: str | None = None,
    timeout_s: float | None = None,
) -> Iterator[StreamChunk]:
    return _gateway.stream(
        ChatRequestPayload(
            messages=messages,
            model=model,
            temperature=temperature,
            max_tokens=max_tokens,
            response_format="text",
            task_type=task_type,
            timeout_s=timeout_s,
        ),
        provider=provider,
    )


def embed_texts(
    texts: list[str],
    *,
    model: str = "auto",
    provider: str | None = None,
) -> EmbeddingResult:
    return _gateway.embed(texts, model=model, provider=provider)


def get_provider_health(check_live: bool = False) -> list[ProviderHealth]:
    return _gateway.get_provider_health(check_live=check_live)


def list_verified_models(include_embeddings: bool = True, check_live: bool = False) -> list[dict[str, Any]]:
    return _gateway.list_verified_models(include_embeddings=include_embeddings, check_live=check_live)
