"""Centralized NEXUS Local Model Registry, capabilities, and task-aware routing policy."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    name: str
    env_key: str | None
    default_base_url: str
    base_url_env: str | None = None
    requires_api_key: bool = False


@dataclass(frozen=True)
class ModelDefinition:
    id: str
    name: str
    provider: str
    api_model: str
    context_window: int
    cost_per_1k_in: float
    cost_per_1k_out: float
    capabilities: tuple[str, ...]
    tier: str  # "local" | "embedding" | "classifier"
    supports_json: bool = True
    supports_streaming: bool = True
    supports_embeddings: bool = False
    embedding_dimensions: int = 0


@dataclass(frozen=True)
class TaskRouteDecision:
    task_type: str
    reason: str
    model_chain: tuple[str, ...]


PROVIDER_SPECS: dict[str, ProviderSpec] = {
    "nexus-local": ProviderSpec(
        id="nexus-local",
        name="NEXUS Local Model Engine",
        env_key=None,
        default_base_url="local://nexus-engine",
        requires_api_key=False,
    ),
}


def _build_registry() -> list[ModelDefinition]:
    default_llm = os.getenv("NEXUS_DEFAULT_LOCAL_MODEL", "nexus-local-llm").strip() or "nexus-local-llm"
    return [
        ModelDefinition(
            id="nexus-local-llm",
            name="NEXUS Local LLM",
            provider="nexus-local",
            api_model=default_llm,
            context_window=8_192,
            cost_per_1k_in=0.0,
            cost_per_1k_out=0.0,
            capabilities=("chat", "reasoning", "planning", "json"),
            tier="local",
        ),
        ModelDefinition(
            id="all-MiniLM-L6-v2",
            name="NEXUS Local MiniLM Embedder",
            provider="nexus-local",
            api_model="all-MiniLM-L6-v2",
            context_window=512,
            cost_per_1k_in=0.0,
            cost_per_1k_out=0.0,
            capabilities=("embeddings",),
            tier="embedding",
            supports_json=False,
            supports_streaming=False,
            supports_embeddings=True,
            embedding_dimensions=384,
        ),
    ]


MODEL_REGISTRY: list[ModelDefinition] = _build_registry()

_ALIASES: dict[str, str] = {
    "auto": "nexus-local-llm",
    "local": "nexus-local-llm",
    "default": "nexus-local-llm",
}

DEFAULT_PROVIDER_ORDER: tuple[str, ...] = ("nexus-local",)

TASK_PREFERRED_MODELS: dict[str, tuple[str, ...]] = {
    "coding": ("nexus-local-llm",),
    "reasoning": ("nexus-local-llm",),
    "planning": ("nexus-local-llm",),
    "longcontext": ("nexus-local-llm",),
    "summarization": ("nexus-local-llm",),
    "realtime": ("nexus-local-llm",),
    "creative": ("nexus-local-llm",),
    "general": ("nexus-local-llm",),
    "embedding": ("all-MiniLM-L6-v2",),
}


def list_models(include_embeddings: bool = True) -> list[ModelDefinition]:
    if include_embeddings:
        return list(MODEL_REGISTRY)
    return [m for m in MODEL_REGISTRY if not m.supports_embeddings]


def get_model_definition(model_id: str) -> ModelDefinition | None:
    cleaned = model_id.strip()
    if not cleaned or cleaned.lower() == "auto":
        return None
    canonical = _ALIASES.get(cleaned, cleaned)
    for m in MODEL_REGISTRY:
        if m.id == canonical or m.api_model == canonical:
            return m
    lowered = canonical.lower()
    for m in MODEL_REGISTRY:
        if m.id.lower() == lowered or m.api_model.lower() == lowered:
            return m
    return None


def get_configured_priority() -> list[str]:
    return ["nexus-local"]


def resolve_task_route(
    task_type: str,
    available_providers: set[str],
    include_embeddings: bool = False,
) -> TaskRouteDecision:
    normalized_task = (task_type or "general").strip().lower()
    if normalized_task not in TASK_PREFERRED_MODELS:
        normalized_task = "general"

    candidates = [
        m
        for m in MODEL_REGISTRY
        if (m.supports_embeddings if include_embeddings else not m.supports_embeddings)
        and m.provider in available_providers
    ]
    chain = tuple(m.id for m in candidates[:1])

    return TaskRouteDecision(
        task_type=normalized_task,
        reason=f"Selected local NEXUS engine chain for '{normalized_task}'",
        model_chain=chain,
    )
