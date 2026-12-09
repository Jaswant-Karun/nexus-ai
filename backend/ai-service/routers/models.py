"""Router — Unified Multi-Provider Model Registry, Health, Completion, and Usage."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from providers.client import (
    complete,
    get_provider_health,
    list_verified_models,
)
from providers.registry import get_configured_priority
from providers.usage import get_usage_tracker

router = APIRouter(prefix="/models", tags=["Models"])


class UnifiedChatMessage(BaseModel):
    role: str = Field(pattern="^(system|user|assistant|tool)$")
    content: str = Field(min_length=1)


class UnifiedCompletionRequest(BaseModel):
    model: str = "auto"
    messages: list[UnifiedChatMessage] = Field(min_length=1)
    temperature: float = Field(default=0.4, ge=0.0, le=2.0)
    max_tokens: int = Field(default=2048, ge=1, le=32768)
    task_type: str = "general"
    provider: str | None = None
    response_format: str = Field(default="text", pattern="^(text|json)$")


@router.get("", summary="List unified model registry and verified availability")
def list_registered_models(include_embeddings: bool = True, verify: bool = False) -> dict[str, Any]:
    health = get_provider_health(check_live=verify)
    models = list_verified_models(include_embeddings=include_embeddings, check_live=verify)
    return {
        "auto": True,
        "priority": get_configured_priority(),
        "providers": [asdict(h) for h in health],
        "models": models,
    }


@router.get("/health", summary="Inspect configured AI providers and live readiness without exposing secrets")
def inspect_provider_health(live: bool = True) -> dict[str, Any]:
    health = get_provider_health(check_live=live)
    any_available = any(h.available for h in health)
    return {
        "status": "healthy" if any_available else "degraded",
        "priority": get_configured_priority(),
        "providers": [asdict(h) for h in health],
        "usage": get_usage_tracker().get_summary(),
    }


@router.get("/usage", summary="Get aggregated token usage and estimated USD cost metrics")
def read_usage_metrics() -> dict[str, Any]:
    return get_usage_tracker().get_summary()


@router.post("/complete", summary="Execute completion via unified multi-provider fallback router")
def run_unified_completion(req: UnifiedCompletionRequest) -> dict[str, Any]:
    msgs = [{"role": m.role, "content": m.content} for m in req.messages]
    resp = complete(
        msgs,
        model=req.model,
        temperature=req.temperature,
        max_tokens=req.max_tokens,
        task_type=req.task_type,
        provider=req.provider,
    )
    return {
        "content": resp.content,
        "model": resp.model,
        "provider": resp.provider,
        "api_model": resp.api_model,
        "usage": {
            "prompt_tokens": resp.prompt_tokens,
            "completion_tokens": resp.completion_tokens,
            "total_tokens": resp.total_tokens,
            "cost_usd": resp.cost_usd,
        },
        "latency_ms": resp.latency_ms,
        "fell_back": resp.fell_back,
        "finish_reason": resp.finish_reason,
    }
