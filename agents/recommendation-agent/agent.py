"""NEXUS AI — Recommendation Agent (multi-criteria comparison, pros/cons, trade-offs, uncertainty & ranking)."""

from __future__ import annotations

import json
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

_COMPARE_SYSTEM = """You are the NEXUS AI Recommendation & Decision Architect.
Evaluate candidate alternatives transparently without exposing chain-of-thought.
Return ONLY valid JSON:
{
  "evaluation_criteria": [{"name": "string", "weight": 0.25, "description": "string"}],
  "alternatives": [
    {
      "name": "Option name",
      "score": 8.4,
      "pros": ["advantage 1"],
      "cons": ["disadvantage 1"],
      "risks": ["risk 1"],
      "evidence_alignment": "how available evidence supports or weakens it"
    }
  ],
  "trade_offs": ["trade-off 1 between Option A and B"],
  "recommended_option": "Winner name",
  "rationale": "Evidence-grounded justification citing available facts",
  "uncertainty": {
    "level": "low|medium|high",
    "reasons": ["what data is missing or uncertain"],
    "missing_data": ["specific unknown"]
  }
}"""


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
    evaluation_criteria: list[dict[str, Any]] = Field(default_factory=list)
    alternatives: list[dict[str, Any]] = Field(default_factory=list)
    trade_offs: list[str] = Field(default_factory=list)
    recommended_option: str = ""
    rationale: str = ""
    uncertainty: dict[str, Any] = Field(default_factory=dict)
    evaluation_method: str = ""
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
        mode = str(req.data.get("mode", "")).lower() if isinstance(req.data, dict) else ""
        criteria = req.data.get("criteria") if isinstance(req.data, dict) else None
        alternatives = req.data.get("alternatives") if isinstance(req.data, dict) else None

        if mode == "compare" or alternatives or ("compare" in req.task.lower() and not req.documents) or not (req.documents or req.data.get("items")):
            candidate_list = (
                [str(x) for x in alternatives]
                if isinstance(alternatives, list)
                else list(req.documents or [])
            )
            return self.compare_and_recommend(
                req.task,
                alternatives=candidate_list,
                criteria=[str(c) for c in criteria] if isinstance(criteria, list) else None,
                evidence_context=req.context,
            )

        items = list(req.documents or [])
        if not items and isinstance(req.data.get("items"), list):
            items = [str(x) for x in req.data["items"]]
        if not items and req.data:
            items = [f"{k}: {v}" for k, v in req.data.items()]
        return self.recommend(req.task, items, top_k=req.top_k)

    def compare_and_recommend(
        self,
        query: str,
        *,
        alternatives: list[str] | None = None,
        criteria: list[str] | None = None,
        evidence_context: str = "",
    ) -> dict[str, Any]:
        self._log("tool.similarity_ranker", "Running multi-criteria comparison & uncertainty assessment")
        alt_text = ", ".join(alternatives) if alternatives else "Derive 2-3 realistic architectural/operational alternatives for the problem."
        crit_text = ", ".join(criteria) if criteria else "Feasibility, Cost/Resource Efficiency, Reliability, Risk & Maintainability"
        user_msg = (
            f"Decision Query: {query}\n"
            f"Candidate Alternatives: {alt_text}\n"
            f"Evaluation Criteria: {crit_text}\n"
            f"Available Evidence & Constraints:\n{evidence_context[:6000] if evidence_context else 'Limited context supplied — communicate uncertainty clearly.'}"
        )

        parsed, resp = self.llm_json(
            [{"role": "system", "content": _COMPARE_SYSTEM}, {"role": "user", "content": user_msg}]
        )
        data = parsed if isinstance(parsed, dict) else {}

        eval_criteria = [dict(c) for c in data.get("evaluation_criteria", []) if isinstance(c, dict)]
        if not eval_criteria:
            eval_criteria = [
                {"name": "Feasibility", "weight": 0.35, "description": "Practical deployability under stated constraints"},
                {"name": "Cost Efficiency", "weight": 0.25, "description": "Resource and budget alignment"},
                {"name": "Reliability & Risk", "weight": 0.25, "description": "Operational resilience and failure modes"},
                {"name": "Maintainability", "weight": 0.15, "description": "Long-term operational complexity"},
            ]

        alt_rows = [dict(a) for a in data.get("alternatives", []) if isinstance(a, dict)]
        trade_offs = [str(t) for t in data.get("trade_offs", []) if str(t).strip()]
        winner = str(data.get("recommended_option") or (alt_rows[0].get("name", "") if alt_rows else ""))
        rationale = str(data.get("rationale") or "")
        uncertainty = data.get("uncertainty") if isinstance(data.get("uncertainty"), dict) else {
            "level": "medium",
            "reasons": ["Dependent on unverified field/deployment assumptions."],
            "missing_data": [],
        }

        answer_parts = []
        if winner:
            answer_parts.append(f"Recommended Option: {winner}")
        if rationale:
            answer_parts.append(f"Rationale: {rationale}")
        if trade_offs:
            answer_parts.append("Key Trade-offs: " + "; ".join(trade_offs[:3]))
        if uncertainty.get("level"):
            answer_parts.append(f"Uncertainty: {uncertainty['level']}")

        return RecommendationOutput(
            query=query,
            total_candidates=len(alt_rows),
            recommendations=alt_rows,
            evaluation_criteria=eval_criteria,
            alternatives=alt_rows,
            trade_offs=trade_offs,
            recommended_option=winner,
            rationale=rationale,
            uncertainty=uncertainty,
            evaluation_method="Weighted multi-criteria comparison against Feasibility, Cost Efficiency, Reliability/Risk, and Maintainability.",
            answer="\n".join(answer_parts) or json.dumps(data),
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def recommend(
        self,
        query: str,
        items: list[str],
        ids: list[str] | None = None,
        metadata: list[dict[str, Any]] | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        if not items:
            return RecommendationOutput(
                query=query,
                total_candidates=0,
                recommendations=[],
                uncertainty={"level": "high", "reasons": ["No candidate options supplied."], "missing_data": ["Candidate items"]},
                evaluation_method="No candidates supplied for ranking.",
            ).model_dump()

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
        alternatives: list[dict[str, Any]] = []
        for rank, (idx, _) in enumerate(scored):
            score = _cosine(q_vec, item_vecs[idx])
            recs.append(
                {
                    "rank": rank + 1,
                    "id": ids[idx] if ids and idx < len(ids) else str(idx),
                    "text": items[idx],
                    "score": round(score, 6),
                    "reason": f"Semantic similarity {score:.1%} to query criteria",
                    "metadata": metadata[idx] if metadata and idx < len(metadata) else {},
                }
            )
            alternatives.append(
                {
                    "name": items[idx][:80],
                    "score": round(score * 10, 2),
                    "pros": [f"Ranks #{rank + 1} in semantic alignment ({score:.1%})"],
                    "cons": ["Qualitative cost/operational risks not independently verified without criteria matrix"],
                    "risks": ["Similarity ranking alone does not validate vendor pricing or runtime SLAs"],
                    "evidence_alignment": f"Cosine similarity {score:.3f} using {used_model}",
                }
            )

        answer = "\n".join(f"{r['rank']}. {r['text']} (score: {r['score']:.3f})" for r in recs)
        uncertainty_level = "medium" if used_model != "tf-cosine" else "high"
        return RecommendationOutput(
            query=query,
            total_candidates=len(items),
            recommendations=recs,
            evaluation_criteria=[
                {"name": "Query Alignment", "weight": 1.0, "description": f"Cosine similarity via {used_model}"}
            ],
            alternatives=alternatives,
            trade_offs=["Higher lexical/semantic overlap does not guarantee lowest implementation cost."],
            recommended_option=recs[0]["text"][:80] if recs else "",
            rationale=f"Selected top match '{recs[0]['text'][:80]}' with similarity score {recs[0]['score']:.3f}." if recs else "",
            uncertainty={
                "level": uncertainty_level,
                "reasons": ["Vector ranking measures textual relevance; empirical benchmarks remain unverified."],
                "missing_data": [],
            },
            evaluation_method=f"Cosine similarity ranking using {used_model}",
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
