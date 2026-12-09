"""NEXUS AI — Recommendation Agent (dense embedding similarity ranking with TF fallback & rationale)."""

from __future__ import annotations

import os
import sys
from typing import Any

import numpy as np
from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.llm_client import embed_texts  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402


def _tf_embed(texts: list[str]) -> list[list[float]]:
    all_words = list({w for t in texts for w in t.lower().split()})
    word_idx = {w: i for i, w in enumerate(all_words)}
    vecs: list[list[float]] = []
    for text in texts:
        vec = [0.0] * len(all_words)
        for w in text.lower().split():
            if w in word_idx:
                vec[word_idx[w]] += 1.0
        norm = sum(x * x for x in vec) ** 0.5
        vecs.append([x / (norm + 1e-8) for x in vec])
    return vecs


def _cosine(a: list[float], b: list[float]) -> float:
    va, vb = np.array(a, np.float32), np.array(b, np.float32)
    return float(np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb) + 1e-8))


class RecommendationOutput(BaseModel):
    agent: str = "recommendation-agent"
    query: str
    total_candidates: int = 0
    recommendations: list[dict[str, Any]] = Field(default_factory=list)
    answer: str = ""
    tokens_used: int = 0
    model: str = "auto"


class RecommendationAgent(BaseSpecializedAgent):
    agent_type = "recommendation"

    def __init__(self, model: str | None = None, spec: AgentSpec | None = None) -> None:
        resolved_spec = spec or get_registered_agent("recommendation")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        items = list(req.documents or [])
        if not items and req.data:
            items = [f"{k}: {v}" for k, v in req.data.items()]
        if not items:
            # Generate recommendations directly when no candidate list supplied
            resp = self.llm_chat(
                [
                    {"role": "system", "content": "Provide ranked, practical recommendations with rationale."},
                    {"role": "user", "content": req.task},
                ]
            )
            return RecommendationOutput(
                query=req.task,
                total_candidates=0,
                recommendations=[],
                answer=resp.content,
                tokens_used=resp.total_tokens,
                model=resp.model,
            ).model_dump()
        return self.recommend(req.task, items, top_k=req.top_k)

    def recommend(
        self,
        query: str,
        items: list[str],
        ids: list[str] | None = None,
        metadata: list[dict[str, Any]] | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        if not items:
            return RecommendationOutput(query=query, total_candidates=0, recommendations=[]).model_dump()

        all_texts = [query] + items
        used_model = "tf-cosine"
        tokens_used = 0
        try:
            emb_res = embed_texts(all_texts, model="auto")
            embeddings = emb_res.embeddings
            used_model = emb_res.model
            tokens_used = emb_res.total_tokens
            self._log("tool.similarity_ranker", f"Ranked via gateway embeddings model={used_model}")
        except Exception:
            embeddings = _tf_embed(all_texts)
            self._log("tool.similarity_ranker", "Ranked via deterministic TF-cosine fallback")

        q_vec = embeddings[0]
        item_vecs = embeddings[1:]
        scored = sorted(
            enumerate(item_vecs),
            key=lambda x: _cosine(q_vec, x[1]),
            reverse=True,
        )[:top_k]
        recs: list[dict[str, Any]] = []
        for rank, (idx, _) in enumerate(scored):
            score = _cosine(q_vec, item_vecs[idx])
            recs.append(
                {
                    "rank": rank + 1,
                    "id": ids[idx] if ids and idx < len(ids) else str(idx),
                    "text": items[idx],
                    "score": round(score, 6),
                    "reason": f"Semantic similarity {score:.1%} to query",
                    "metadata": metadata[idx] if metadata and idx < len(metadata) else {},
                }
            )
        answer = "\n".join(f"{r['rank']}. {r['text']} (score: {r['score']:.3f})" for r in recs)
        return RecommendationOutput(
            query=query,
            total_candidates=len(items),
            recommendations=recs,
            answer=answer,
            tokens_used=tokens_used,
            model=used_model,
        ).model_dump()

    def explain(self, query: str, item: str) -> str:
        resp = self.llm_chat(
            [{"role": "user", "content": f"In 1-2 concise sentences, why is this relevant?\nQuery: {query}\nItem: {item}"}]
        )
        return resp.content


def create_agent(spec: AgentSpec | None = None) -> RecommendationAgent:
    return RecommendationAgent(spec=spec)


def run(query: str, items: list[str] | None = None, top_k: int = 5) -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=query, documents=items or [], top_k=top_k))
    return res.data if res.success else {"agent": "recommendation-agent", "query": query, "recommendations": [], "error": res.error}
