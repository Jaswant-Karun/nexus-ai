"""
NEXUS AI — Universal LLM Client Bridge
Delegates to the unified multi-provider layer (`backend/ai-service/providers`)
supporting Google Gemini, OpenAI, Anthropic, xAI Grok, DeepSeek, and Ollama.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

# Ensure backend/ai-service is on sys.path so `providers.*` imports cleanly
_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2] / "backend" / "ai-service"
if str(_AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_AI_SERVICE_ROOT))

from providers.client import (  # noqa: E402
    complete,
    complete_json,
    embed_texts,
    get_gateway,
    get_provider_health,
    list_verified_models,
    stream_complete,
)
from providers.base import ProviderError  # noqa: E402


def _best_provider() -> str:
    health = get_provider_health(check_live=False)
    for item in health:
        if item.available:
            return item.id
    raise ProviderError(
        503,
        "No AI provider configured. Set GOOGLE_AI_API_KEY, ANTHROPIC_API_KEY, OPENAI_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY, or enable Ollama.",
        provider="none",
        reason="missing_credentials",
    )


def chat(
    messages: list[dict[str, str]],
    model: str = "auto",
    temperature: float = 0.4,
    max_tokens: int = 4096,
    provider: str | None = None,
    task_type: str = "general",
) -> tuple[str, int]:
    """
    Execute a completion through the unified multi-provider gateway.
    Returns (text_response, total_tokens).
    """
    resp = complete(
        messages,
        model=model,
        temperature=temperature,
        max_tokens=max_tokens,
        task_type=task_type,
        provider=provider,
    )
    return resp.content, resp.total_tokens


def simple(
    prompt: str,
    system: str = "",
    model: str = "auto",
    temperature: float = 0.4,
    task_type: str = "general",
) -> tuple[str, int]:
    """Convenience wrapper for single-turn prompts."""
    msgs: list[dict[str, str]] = []
    if system:
        msgs.append({"role": "system", "content": system})
    msgs.append({"role": "user", "content": prompt})
    return chat(msgs, model=model, temperature=temperature, task_type=task_type)


def provider_info(check_live: bool = False) -> dict[str, Any]:
    """Return active provider, model, and verified availability map without exposing API keys."""
    health = get_provider_health(check_live=check_live)
    active = next((h for h in health if h.available), None)
    status = {h.id: h.available for h in health}

    verified_models = list_verified_models(include_embeddings=False, check_live=check_live)
    active_model = "unconfigured"
    if active:
        matching = [m["id"] for m in verified_models if m["provider"] == active.id and m["available"]]
        if matching:
            active_model = matching[0]

    return {
        "active_provider": active.id if active else "none",
        "active_model": active_model,
        "provider_status": status,
        "providers": [
            {
                "id": h.id,
                "name": h.name,
                "configured": h.configured,
                "available": h.available,
                "status": h.status,
                "models": h.models,
                "latency_ms": h.latency_ms,
                "error": h.error,
            }
            for h in health
        ],
        "message": (
            f"Using {active.name} ({active_model})"
            if active
            else "No AI providers are configured or reachable."
        ),
    }


__all__ = [
    "ProviderError",
    "chat",
    "complete",
    "complete_json",
    "embed_texts",
    "get_gateway",
    "provider_info",
    "simple",
    "stream_complete",
]
