"""Unified NEXUS AI multi-provider abstraction layer."""

from providers.base import (
    BaseLLMProvider,
    ChatRequestPayload,
    EmbeddingResult,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
)
from providers.client import (
    LLMGateway,
    complete,
    complete_json,
    embed_texts,
    get_gateway,
    get_provider_health,
    list_verified_models,
    stream_complete,
)
from providers.registry import (
    MODEL_REGISTRY,
    PROVIDER_SPECS,
    ModelDefinition,
    ProviderSpec,
    TaskRouteDecision,
    get_configured_priority,
    get_model_definition,
    list_models,
    resolve_task_route,
)
from providers.usage import UsageTracker, get_usage_tracker

__all__ = [
    "BaseLLMProvider",
    "ChatRequestPayload",
    "EmbeddingResult",
    "LLMGateway",
    "MODEL_REGISTRY",
    "ModelDefinition",
    "PROVIDER_SPECS",
    "ProviderError",
    "ProviderHealth",
    "ProviderResponse",
    "ProviderSpec",
    "StreamChunk",
    "TaskRouteDecision",
    "UsageTracker",
    "complete",
    "complete_json",
    "embed_texts",
    "get_configured_priority",
    "get_gateway",
    "get_model_definition",
    "get_provider_health",
    "get_usage_tracker",
    "list_models",
    "list_verified_models",
    "resolve_task_route",
    "stream_complete",
]
