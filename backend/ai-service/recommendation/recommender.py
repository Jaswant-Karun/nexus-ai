"""Embedding-based semantic recommendation engine via unified embedding gateway."""

from __future__ import annotations

import numpy as np

from providers.client import embed_texts
from schemas.recommendation import RecommendItem, RecommendRequest, RecommendResponse


def _cosine(a: list[float], b: list[float]) -> float:
    va = np.array(a, dtype=np.float32)
    vb = np.array(b, dtype=np.float32)
    return float(np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb) + 1e-8))


def recommend(req: RecommendRequest) -> RecommendResponse:
    if not req.item_texts:
        return RecommendResponse(
            query=req.query,
            items=[],
            strategy=req.strategy,
            model=req.embed_model,
            total_candidates=0,
        )

    all_texts = [req.query] + req.item_texts
    embed_res = embed_texts(all_texts, model=req.embed_model or "auto")
    embeddings = embed_res.embeddings

    query_vec = embeddings[0]
    item_vecs = embeddings[1:]

    scored: list[tuple[float, int]] = []
    for i, vec in enumerate(item_vecs):
        score = _cosine(query_vec, vec)
        scored.append((score, i))

    scored.sort(key=lambda x: x[0], reverse=True)
    top = scored[: req.top_k]

    items: list[RecommendItem] = []
    for _, (score, idx) in enumerate(top):
        item_id = req.item_ids[idx] if idx < len(req.item_ids) else str(idx)
        metadata = req.item_metadata[idx] if idx < len(req.item_metadata) else {}
        items.append(
            RecommendItem(
                id=item_id,
                text=req.item_texts[idx],
                score=round(score, 6),
                reason=f"Semantic similarity {score:.2%} to query",
                metadata=metadata,
            )
        )

    return RecommendResponse(
        query=req.query,
        items=items,
        strategy=req.strategy,
        model=embed_res.model,
        total_candidates=len(req.item_texts),
    )
