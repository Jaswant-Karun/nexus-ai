"""Local Model Engine adapter interface (Milestone 2 boundary prior to Milestone 3 runtime)."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Iterator

from providers.base import (
    BaseLLMProvider,
    ChatRequestPayload,
    EmbeddingResult,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
)
from providers.registry import list_models


class NexusLocalAdapter(BaseLLMProvider):
    """
    Internal Local Model Engine adapter.
    Until Milestone 3 (Local Model Engine) loads local model weights, this adapter
    honestly reports LOCAL_MODEL_NOT_AVAILABLE instead of calling external APIs or faking output.
    """

    id = "nexus-local"
    name = "NEXUS Local Model Engine"

    def _models_dir(self) -> str:
        return os.getenv("NEXUS_LOCAL_MODELS_DIR", "./models").strip() or "./models"

    def is_available(self, check_live: bool = False) -> bool:
        # Local inference runtime is implemented in Milestone 3.
        return False

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        model_ids = [m.id for m in list_models() if m.provider == self.id]
        default_model = os.getenv("NEXUS_DEFAULT_LOCAL_MODEL", "nexus-local-llm").strip() or "nexus-local-llm"
        checked_at = datetime.now(timezone.utc).isoformat()
        return ProviderHealth(
            id=self.id,
            name=self.name,
            configured=True,
            available=False,
            status="unavailable",
            base_url=f"local://{self._models_dir()}",
            models=model_ids,
            error="LOCAL_MODEL_NOT_AVAILABLE: Local Model Engine is not yet initialized (Milestone 3).",
            reachable=False,
            default_model=default_model,
            last_checked_at=checked_at,
            last_error_category="local_model_not_available",
        )

    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        raise ProviderError(
            503,
            "LOCAL_MODEL_NOT_AVAILABLE: Local inference engine is not yet initialized (Milestone 3).",
            provider=self.id,
            model=api_model,
            reason="connection",
            retryable=False,
        )

    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        raise ProviderError(
            503,
            "LOCAL_MODEL_NOT_AVAILABLE: Local streaming inference is not yet initialized (Milestone 3).",
            provider=self.id,
            model=api_model,
            reason="connection",
            retryable=False,
        )
        yield  # pragma: no cover

    def embed(self, texts: list[str], api_model: str) -> EmbeddingResult:
        raise ProviderError(
            503,
            "LOCAL_MODEL_NOT_AVAILABLE: Local embedding model is not loaded (Milestone 3/7).",
            provider=self.id,
            model=api_model,
            reason="connection",
            retryable=False,
        )


def create_provider_adapters() -> dict[str, BaseLLMProvider]:
    return {
        "nexus-local": NexusLocalAdapter(),
    }
