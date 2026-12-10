"""Router — Unified Embedding endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from embeddings.openai_embedder import embed_request, similarity_request
from providers.base import ProviderError
from providers.client import list_verified_models
from schemas.embedding import (
    EmbedRequest,
    EmbedResponse,
    SimilarityRequest,
    SimilarityResponse,
)

router = APIRouter(prefix="/embeddings", tags=["Embeddings"])


@router.post(
    "/embed",
    response_model=EmbedResponse,
    summary="Generate embeddings through unified multi-provider router",
)
def create_embeddings(request: EmbedRequest) -> EmbedResponse:
    """Generate normalized embeddings using configured primary & fallback providers (Gemini/OpenAI/Ollama)."""
    try:
        return embed_request(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post(
    "/similarity",
    response_model=SimilarityResponse,
    summary="Compute cosine similarity between two texts",
)
def compute_similarity(request: SimilarityRequest) -> SimilarityResponse:
    try:
        return similarity_request(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/models", summary="List verified embedding models across configured providers")
def list_models() -> dict:
    verified = [
        m for m in list_verified_models(include_embeddings=True) if m.get("supports_embeddings")
    ]
    return {"models": verified}
