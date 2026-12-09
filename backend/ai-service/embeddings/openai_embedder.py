"""Unified embedding pipeline with batching, normalization, and caching."""

from __future__ import annotations

import hashlib

import numpy as np

from providers.client import embed_texts as gateway_embed_texts
from schemas.embedding import (
    EmbedRequest,
    EmbedResponse,
    SimilarityRequest,
    SimilarityResponse,
)

# In-memory cache (key = sha256(model + text))
_cache: dict[str, list[float]] = {}


def _cache_key(text: str, model: str) -> str:
    return hashlib.sha256(f"{model}::{text}".encode()).hexdigest()


def embed_texts(
    texts: list[str],
    model: str = "auto",
    normalize: bool = True,
) -> tuple[list[list[float]], int]:
    """Return (embeddings, total_tokens) routed across Gemini/OpenAI/Ollama embeddings."""
    vectors: list[list[float] | None] = [None] * len(texts)
    uncached_idx: list[int] = []
    uncached_text: list[str] = []

    for i, t in enumerate(texts):
        key = _cache_key(t, model)
        if key in _cache:
            vectors[i] = _cache[key]
        else:
            uncached_idx.append(i)
            uncached_text.append(t)

    tokens = 0
    if uncached_text:
        res = gateway_embed_texts(uncached_text, model=model or "auto")
        tokens = res.total_tokens
        for list_pos, vec in enumerate(res.embeddings):
            if normalize:
                arr = np.array(vec, dtype=np.float32)
                norm = float(np.linalg.norm(arr))
                if norm > 0:
                    vec = (arr / norm).tolist()
            orig_i = uncached_idx[list_pos]
            vectors[orig_i] = vec
            _cache[_cache_key(texts[orig_i], model)] = vec

    return vectors, tokens  # type: ignore[return-value]


def embed_request(req: EmbedRequest) -> EmbedResponse:
    vecs, tokens = embed_texts(req.texts, req.model.value, req.normalize)
    dims = len(vecs[0]) if vecs else 0
    return EmbedResponse(
        model=req.model.value,
        embeddings=vecs,
        dimensions=dims,
        token_count=tokens,
    )


def cosine_similarity(a: list[float], b: list[float]) -> float:
    va = np.array(a, dtype=np.float32)
    vb = np.array(b, dtype=np.float32)
    dot = float(np.dot(va, vb))
    norm = float(np.linalg.norm(va) * np.linalg.norm(vb))
    return round(dot / norm if norm > 0 else 0.0, 6)


def similarity_request(req: SimilarityRequest) -> SimilarityResponse:
    [va, vb], _ = embed_texts([req.text_a, req.text_b], req.model.value)
    score = cosine_similarity(va, vb)
    return SimilarityResponse(
        text_a=req.text_a,
        text_b=req.text_b,
        score=score,
        model=req.model.value,
    )
