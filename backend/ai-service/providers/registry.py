"""Centralized NEXUS AI Model Registry, capabilities, and task-aware routing policy."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


@dataclass(frozen=True)
class ProviderSpec:
    id: str
    name: str
    env_key: str | None
    default_base_url: str
    base_url_env: str | None = None
    requires_api_key: bool = True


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
    tier: str  # "flagship" | "fast" | "reasoning" | "local" | "embedding"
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
    "gemini": ProviderSpec(
        id="gemini",
        name="Google Gemini",
        env_key="GOOGLE_AI_API_KEY",
        default_base_url="https://generativelanguage.googleapis.com/v1beta",
    ),
    "openai": ProviderSpec(
        id="openai",
        name="OpenAI",
        env_key="OPENAI_API_KEY",
        default_base_url="https://api.openai.com/v1",
        base_url_env="OPENAI_BASE_URL",
    ),
    "anthropic": ProviderSpec(
        id="anthropic",
        name="Anthropic",
        env_key="ANTHROPIC_API_KEY",
        default_base_url="https://api.anthropic.com/v1",
    ),
    "grok": ProviderSpec(
        id="grok",
        name="xAI Grok",
        env_key="XAI_API_KEY",
        default_base_url="https://api.x.ai/v1",
    ),
    "deepseek": ProviderSpec(
        id="deepseek",
        name="DeepSeek",
        env_key="DEEPSEEK_API_KEY",
        default_base_url="https://api.deepseek.com/v1",
    ),
    "ollama": ProviderSpec(
        id="ollama",
        name="Ollama Local",
        env_key=None,
        default_base_url="http://127.0.0.1:11434",
        base_url_env="OLLAMA_BASE_URL",
        requires_api_key=False,
    ),
}


def _build_registry() -> list[ModelDefinition]:
    return [
        # Gemini
        ModelDefinition(
            id="gemini-2.5-pro",
            name="Gemini 2.5 Pro",
            provider="gemini",
            api_model=os.getenv("GEMINI_MODEL_PRO", os.getenv("GOOGLE_AI_MODEL", "gemini-2.5-pro")),
            context_window=1_000_000,
            cost_per_1k_in=0.00125,
            cost_per_1k_out=0.005,
            capabilities=("chat", "vision", "tools", "long-context", "reasoning", "json"),
            tier="flagship",
        ),
        ModelDefinition(
            id="gemini-2.5-flash",
            name="Gemini 2.5 Flash",
            provider="gemini",
            api_model=os.getenv("GOOGLE_AI_MODEL", os.getenv("GEMINI_MODEL_FLASH", "gemini-2.5-flash")),
            context_window=1_000_000,
            cost_per_1k_in=0.000075,
            cost_per_1k_out=0.0003,
            capabilities=("chat", "vision", "tools", "long-context", "json"),
            tier="fast",
        ),
        ModelDefinition(
            id="text-embedding-004",
            name="Gemini Text Embedding 004",
            provider="gemini",
            api_model=os.getenv("GEMINI_EMBED_MODEL", "text-embedding-004"),
            context_window=2_048,
            cost_per_1k_in=0.00001,
            cost_per_1k_out=0.0,
            capabilities=("embeddings",),
            tier="embedding",
            supports_json=False,
            supports_streaming=False,
            supports_embeddings=True,
            embedding_dimensions=768,
        ),
        # OpenAI
        ModelDefinition(
            id="gpt-4o",
            name="GPT-4o",
            provider="openai",
            api_model=os.getenv("OPENAI_MODEL_GPT4O", "gpt-4o"),
            context_window=128_000,
            cost_per_1k_in=0.0025,
            cost_per_1k_out=0.01,
            capabilities=("chat", "vision", "tools", "reasoning", "json"),
            tier="flagship",
        ),
        ModelDefinition(
            id="gpt-5",
            name="GPT-5",
            provider="openai",
            api_model=os.getenv("OPENAI_MODEL_GPT5", "gpt-4o"),
            context_window=400_000,
            cost_per_1k_in=0.005,
            cost_per_1k_out=0.015,
            capabilities=("chat", "vision", "tools", "reasoning", "json"),
            tier="flagship",
        ),
        ModelDefinition(
            id="gpt-4o-mini",
            name="GPT-4o mini",
            provider="openai",
            api_model=os.getenv("OPENAI_MODEL_GPT4O_MINI", "gpt-4o-mini"),
            context_window=128_000,
            cost_per_1k_in=0.00015,
            cost_per_1k_out=0.0006,
            capabilities=("chat", "vision", "tools", "json"),
            tier="fast",
        ),
        ModelDefinition(
            id="gpt-5-mini",
            name="GPT-5 mini",
            provider="openai",
            api_model=os.getenv("OPENAI_MODEL_GPT5_MINI", "gpt-4o-mini"),
            context_window=400_000,
            cost_per_1k_in=0.0004,
            cost_per_1k_out=0.0016,
            capabilities=("chat", "vision", "tools", "json"),
            tier="fast",
        ),
        ModelDefinition(
            id="text-embedding-3-small",
            name="OpenAI Embedding 3 Small",
            provider="openai",
            api_model="text-embedding-3-small",
            context_window=8_191,
            cost_per_1k_in=0.00002,
            cost_per_1k_out=0.0,
            capabilities=("embeddings",),
            tier="embedding",
            supports_json=False,
            supports_streaming=False,
            supports_embeddings=True,
            embedding_dimensions=1536,
        ),
        ModelDefinition(
            id="text-embedding-3-large",
            name="OpenAI Embedding 3 Large",
            provider="openai",
            api_model="text-embedding-3-large",
            context_window=8_191,
            cost_per_1k_in=0.00013,
            cost_per_1k_out=0.0,
            capabilities=("embeddings",),
            tier="embedding",
            supports_json=False,
            supports_streaming=False,
            supports_embeddings=True,
            embedding_dimensions=3072,
        ),
        # Anthropic
        ModelDefinition(
            id="claude-3-5-sonnet",
            name="Claude 3.5 Sonnet",
            provider="anthropic",
            api_model=os.getenv("ANTHROPIC_MODEL_SONNET", "claude-3-5-sonnet-20241022"),
            context_window=200_000,
            cost_per_1k_in=0.003,
            cost_per_1k_out=0.015,
            capabilities=("chat", "vision", "tools", "long-context", "reasoning", "json"),
            tier="flagship",
        ),
        ModelDefinition(
            id="claude-sonnet",
            name="Claude Sonnet",
            provider="anthropic",
            api_model=os.getenv("ANTHROPIC_MODEL_SONNET", "claude-3-5-sonnet-20241022"),
            context_window=200_000,
            cost_per_1k_in=0.003,
            cost_per_1k_out=0.015,
            capabilities=("chat", "vision", "tools", "long-context", "reasoning", "json"),
            tier="flagship",
        ),
        ModelDefinition(
            id="claude-opus",
            name="Claude Opus",
            provider="anthropic",
            api_model=os.getenv("ANTHROPIC_MODEL_OPUS", "claude-3-opus-20240229"),
            context_window=200_000,
            cost_per_1k_in=0.015,
            cost_per_1k_out=0.075,
            capabilities=("chat", "vision", "tools", "long-context", "reasoning", "json"),
            tier="flagship",
        ),
        # xAI Grok
        ModelDefinition(
            id="grok",
            name="xAI Grok",
            provider="grok",
            api_model=os.getenv("XAI_MODEL_GROK", "grok-4"),
            context_window=256_000,
            cost_per_1k_in=0.005,
            cost_per_1k_out=0.015,
            capabilities=("chat", "vision", "tools", "realtime", "json"),
            tier="flagship",
        ),
        # DeepSeek
        ModelDefinition(
            id="deepseek-chat",
            name="DeepSeek Chat",
            provider="deepseek",
            api_model=os.getenv("DEEPSEEK_MODEL_CHAT", "deepseek-chat"),
            context_window=128_000,
            cost_per_1k_in=0.00014,
            cost_per_1k_out=0.00028,
            capabilities=("chat", "tools", "json"),
            tier="fast",
        ),
        ModelDefinition(
            id="deepseek-reasoner",
            name="DeepSeek Reasoner",
            provider="deepseek",
            api_model=os.getenv("DEEPSEEK_MODEL_REASONER", "deepseek-reasoner"),
            context_window=128_000,
            cost_per_1k_in=0.00014,
            cost_per_1k_out=0.00028,
            capabilities=("chat", "reasoning", "json"),
            tier="reasoning",
        ),
        # Ollama Local Inference
        ModelDefinition(
            id="llama3.2",
            name="Llama 3.2 (Ollama Local)",
            provider="ollama",
            api_model=os.getenv("OLLAMA_MODEL", "llama3.2"),
            context_window=128_000,
            cost_per_1k_in=0.0,
            cost_per_1k_out=0.0,
            capabilities=("chat", "local", "json"),
            tier="local",
        ),
        ModelDefinition(
            id="nomic-embed-text",
            name="Nomic Embed Text (Ollama Local)",
            provider="ollama",
            api_model=os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text"),
            context_window=8_192,
            cost_per_1k_in=0.0,
            cost_per_1k_out=0.0,
            capabilities=("embeddings", "local"),
            tier="embedding",
            supports_json=False,
            supports_streaming=False,
            supports_embeddings=True,
            embedding_dimensions=768,
        ),
    ]


MODEL_REGISTRY: list[ModelDefinition] = _build_registry()

_ALIASES: dict[str, str] = {
    "models/gemini-2.5-pro": "gemini-2.5-pro",
    "models/gemini-2.5-flash": "gemini-2.5-flash",
    "gemini-1.5-pro": "gemini-2.5-pro",
    "gemini-1.5-flash": "gemini-2.5-flash",
    "claude-3-5-sonnet-20241022": "claude-3-5-sonnet",
    "claude-3-5-haiku-20241022": "claude-sonnet",
    "grok-4": "grok",
}

DEFAULT_PROVIDER_ORDER: tuple[str, ...] = ("gemini", "anthropic", "openai", "deepseek", "grok", "ollama")

TASK_PREFERRED_MODELS: dict[str, tuple[str, ...]] = {
    "coding": ("gemini-2.5-pro", "claude-3-5-sonnet", "gpt-4o", "deepseek-reasoner", "llama3.2"),
    "reasoning": ("gemini-2.5-pro", "deepseek-reasoner", "claude-3-5-sonnet", "gpt-4o", "llama3.2"),
    "planning": ("gemini-2.5-pro", "gpt-4o", "claude-3-5-sonnet", "deepseek-chat", "llama3.2"),
    "longcontext": ("gemini-2.5-pro", "claude-3-5-sonnet", "claude-opus", "gpt-4o", "llama3.2"),
    "summarization": ("gemini-2.5-flash", "gpt-4o-mini", "claude-3-5-sonnet", "deepseek-chat", "llama3.2"),
    "realtime": ("gemini-2.5-flash", "grok", "gpt-4o", "llama3.2"),
    "creative": ("gemini-2.5-pro", "claude-opus", "gpt-4o", "deepseek-chat", "llama3.2"),
    "general": ("gemini-2.5-flash", "gpt-4o-mini", "claude-3-5-sonnet", "deepseek-chat", "llama3.2"),
    "embedding": ("text-embedding-004", "text-embedding-3-small", "nomic-embed-text"),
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
    primary = os.getenv("AI_PRIMARY_PROVIDER", "").strip().lower()
    fallback_raw = os.getenv("AI_FALLBACK_PROVIDERS", "").strip().lower()

    order: list[str] = []
    if primary and primary in PROVIDER_SPECS:
        order.append(primary)
    if fallback_raw:
        for item in fallback_raw.split(","):
            pid = item.strip()
            if pid in PROVIDER_SPECS and pid not in order:
                order.append(pid)
    for pid in DEFAULT_PROVIDER_ORDER:
        if pid not in order:
            order.append(pid)
    return order


def resolve_task_route(
    task_type: str,
    available_providers: set[str],
    include_embeddings: bool = False,
) -> TaskRouteDecision:
    normalized_task = (task_type or "general").strip().lower()
    if normalized_task not in TASK_PREFERRED_MODELS:
        normalized_task = "general"

    preferred = list(TASK_PREFERRED_MODELS[normalized_task])
    priority = get_configured_priority()
    priority_rank = {pid: idx for idx, pid in enumerate(priority)}

    candidates = [
        m
        for m in MODEL_REGISTRY
        if (m.supports_embeddings if include_embeddings else not m.supports_embeddings)
    ]

    def _sort_key(m: ModelDefinition) -> tuple[int, int]:
        pref_idx = preferred.index(m.id) if m.id in preferred else 99
        prov_idx = priority_rank.get(m.provider, 99)
        # Honor configured AI_PRIMARY_PROVIDER first if explicitly set, then task preference
        has_explicit_primary = bool(os.getenv("AI_PRIMARY_PROVIDER", "").strip())
        if has_explicit_primary:
            return (prov_idx, pref_idx)
        return (pref_idx, prov_idx)

    available_candidates = [m for m in candidates if m.provider in available_providers]
    ordered = sorted(available_candidates, key=_sort_key)

    # Pick the highest-ranked model per provider so fallback advances across providers cleanly
    seen_providers: set[str] = set()
    per_provider: list[str] = []
    for m in ordered:
        if m.provider not in seen_providers:
            seen_providers.add(m.provider)
            per_provider.append(m.id)
    chain = tuple(per_provider)

    return TaskRouteDecision(
        task_type=normalized_task,
        reason=f"Selected task-aware chain for '{normalized_task}' using priority {priority}",
        model_chain=chain,
    )
