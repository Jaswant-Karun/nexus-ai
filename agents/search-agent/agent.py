"""NEXUS AI — Search Agent (BM25 ranking + cited answer synthesis)."""

from __future__ import annotations

import os
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402


class SearchResult(BaseModel):
    id: str
    text: str
    score: float
    metadata: dict[str, Any] = Field(default_factory=dict)


class SearchOutput(BaseModel):
    agent: str = "search-agent"
    query: str
    answer: str
    hits: list[dict[str, Any]] = Field(default_factory=list)
    tokens_used: int = 0
    model: str = "auto"


def _bm25_score(query: str, doc: str) -> float:
    q_terms = set(query.lower().split())
    d_terms = doc.lower().split()
    tf = sum(d_terms.count(w) for w in q_terms) / max(len(d_terms), 1)
    return tf * len(q_terms & set(d_terms)) / max(len(q_terms), 1)


class SearchAgent(BaseSpecializedAgent):
    agent_type = "search"

    def __init__(self, model: str | None = None, spec: AgentSpec | None = None) -> None:
        resolved_spec = spec or get_registered_agent("search")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        docs = list(req.documents or [])
        if not docs and req.context:
            docs = [req.context]
        return self.answer(req.task, docs, top_k=req.top_k)

    def search(
        self,
        query: str,
        documents: list[str],
        ids: list[str] | None = None,
        metadata: list[dict[str, Any]] | None = None,
        top_k: int = 5,
    ) -> list[SearchResult]:
        scored: list[tuple[float, SearchResult]] = []
        for i, doc in enumerate(documents):
            score = _bm25_score(query, doc)
            scored.append(
                (
                    score,
                    SearchResult(
                        id=ids[i] if ids and i < len(ids) else str(i),
                        text=doc,
                        score=round(score, 6),
                        metadata=metadata[i] if metadata and i < len(metadata) else {},
                    ),
                )
            )
        scored.sort(key=lambda x: x[0], reverse=True)
        return [r for _, r in scored[:top_k]]

    def answer(self, query: str, documents: list[str], top_k: int = 5) -> dict[str, Any]:
        hits = self.search(query, documents, top_k=top_k)
        self._log("tool.bm25_retriever", f"Scored {len(documents)} documents, kept top {len(hits)}")
        if not hits:
            return SearchOutput(query=query, answer="No relevant documents were supplied for search.").model_dump()

        context = "\n\n".join(
            f"[Result {i + 1}] (score={h.score:.3f})\n{h.text[:700]}"
            for i, h in enumerate(hits)
        )
        resp = self.llm_chat(
            [
                {"role": "system", "content": "Answer the query using ONLY the search results below. Cite inline [Result N]."},
                {"role": "system", "content": f"Search results:\n{context}"},
                {"role": "user", "content": query},
            ]
        )
        return SearchOutput(
            query=query,
            answer=resp.content,
            hits=[{"id": h.id, "score": h.score, "text": h.text[:200]} for h in hits],
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()


def create_agent(spec: AgentSpec | None = None) -> SearchAgent:
    return SearchAgent(spec=spec)


def run(query: str, documents: list[str] | None = None, top_k: int = 5) -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=query, documents=documents or [], top_k=top_k))
    return res.data if res.success else {"agent": "search-agent", "query": query, "answer": "", "hits": [], "error": res.error}
