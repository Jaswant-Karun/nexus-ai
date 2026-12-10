"""Unified embedding pipeline with provider routing, batching, L2 normalization, and SHA-256 caching."""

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

# In-memory cache (key = sha256(provider + model + text))
_cache: dict[str, tuple[list[float], str, str]] = {}


def _cache_key(text: str, model: str, provider: str | None) -> str:
    return hashlib.sha256(f"{provider or 'auto'}::{model or 'auto'}::{text}".encode()).hexdigest()


def embed_texts_detailed(
    texts: list[str],
    model: str = "auto",
    *,
    provider: str | None = None,
    normalize: bool = True,
    batch_size: int = 64,
) -> tuple[list[list[float]], int, str, str]:
    """Return (embeddings, total_tokens, model_used, provider_used) via unified multi-provider gateway."""
    if not texts:
        return [], 0, "none", "none"

    resolved_model = (model or "auto").strip()
    vectors: list[list[float] | None] = [None] * len(texts)
    uncached_idx: list[int] = []
    uncached_text: list[str] = []
    used_model = resolved_model
    used_provider = provider or ""

    for i, t in enumerate(texts):
        key = _cache_key(t, resolved_model, provider)
        if key in _cache:
            vec, m_used, p_used = _cache[key]
            vectors[i] = vec
            used_model = m_used
            used_provider = p_used
        else:
            uncached_idx.append(i)
            uncached_text.append(t)

    tokens = 0
    if uncached_text:
        if resolved_model.startswith("all-"):
            from embeddings.local_embedder import embed_local

            all_vecs: list[list[float]] = embed_local(uncached_text, model_name=resolved_model, normalize=normalize)
            used_model = resolved_model
            used_provider = "local"
            for list_pos, vec in enumerate(all_vecs):
                orig_i = uncached_idx[list_pos]
                vectors[orig_i] = vec
                _cache[_cache_key(texts[orig_i], resolved_model, provider)] = (vec, used_model, used_provider)
        else:
            for start in range(0, len(uncached_text), max(1, batch_size)):
                batch_texts = uncached_text[start : start + max(1, batch_size)]
                res = gateway_embed_texts(batch_texts, model=resolved_model, provider=provider)
                tokens += res.total_tokens
                used_model = res.model or resolved_model
                used_provider = res.provider or (provider or "")
                for offset, vec in enumerate(res.embeddings):
                    if normalize:
                        arr = np.array(vec, dtype=np.float32)
                        norm = float(np.linalg.norm(arr))
                        if norm > 0:
                            vec = (arr / norm).tolist()
                    orig_i = uncached_idx[start + offset]
                    vectors[orig_i] = vec
                    _cache[_cache_key(texts[orig_i], resolved_model, provider)] = (vec, used_model, used_provider)

    return vectors, tokens, used_model, used_provider  # type: ignore[return-value]


def embed_texts(
    texts: list[str],
    model: str = "auto",
    normalize: bool = True,
) -> tuple[list[list[float]], int]:
    """Return (embeddings, total_tokens) routed across Gemini/OpenAI/Ollama embeddings."""
    vectors, tokens, _, _ = embed_texts_detailed(texts, model=model, normalize=normalize)
    return vectors, tokens


def embed_request(req: EmbedRequest) -> EmbedResponse:
    vecs, tokens, used_model, used_provider = embed_texts_detailed(
        req.texts,
        model=req.model,
        provider=req.provider,
        normalize=req.normalize,
    )
    dims = len(vecs[0]) if vecs else 0
    return EmbedResponse(
        model=used_model,
        provider=used_provider,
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
    [va, vb], _, used_model, used_provider = embed_texts_detailed(
        [req.text_a, req.text_b],
        model=req.model,
        provider=req.provider,
    )
    score = cosine_similarity(va, vb)
    return SimilarityResponse(
        text_a=req.text_a,
        text_b=req.text_b,
        score=score,
        model=used_model,
        provider=used_provider,
    )
