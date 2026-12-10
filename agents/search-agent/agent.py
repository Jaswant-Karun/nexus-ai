"""NEXUS AI — Search Agent (Configurable External Search + BM25 Ranking + Grounded Citations)."""

from __future__ import annotations

import os
import re
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402
from shared.search_engine import (  # noqa: E402
    ExternalSearchRequest,
    EvidenceClaim,
    execute_external_search,
    extract_evidence_claims,
    validate_and_canonicalize_url,
)


class SearchResult(BaseModel):
    id: str
    citation_index: int = 0
    text: str
    title: str = "Workspace Passage"
    url: str | None = None
    domain: str | None = None
    published_at: str | None = None
    provider: str = "workspace"
    score: float
    metadata: dict[str, Any] = Field(default_factory=dict)


class SearchOutput(BaseModel):
    agent: str = "search-agent"
    query: str
    answer: str
    provider_used: str = "workspace"
    provider_status: str = "ok"
    hits: list[dict[str, Any]] = Field(default_factory=list)
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    duplicates_removed: int = 0
    invalid_urls_rejected: int = 0
    tokens_used: int = 0
    model: str = "auto"


def _bm25_score(query: str, doc: str) -> float:
    q_terms = {t for t in re.findall(r"[a-z0-9]{2,}", query.lower())}
    d_terms = re.findall(r"[a-z0-9]{2,}", doc.lower())
    if not q_terms or not d_terms:
        return 0.0
    tf = sum(d_terms.count(w) for w in q_terms) / max(len(d_terms), 1)
    coverage = len(q_terms & set(d_terms)) / len(q_terms)
    return min(1.0, (tf * 1.5 + coverage * 0.75))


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
        use_external = bool(req.data.get("external_search", True))
        provider = str(req.data.get("provider", "auto"))
        return self.answer(
            req.task,
            docs,
            top_k=req.top_k,
            use_external=use_external,
            provider=provider,
            allowed_domains=list(req.data.get("allowed_domains") or []),
            blocked_domains=list(req.data.get("blocked_domains") or []),
        )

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
            meta = metadata[i] if metadata and i < len(metadata) else {}
            url_parts = validate_and_canonicalize_url(meta.get("url"))
            score = _bm25_score(query, doc)
            scored.append(
                (
                    score,
                    SearchResult(
                        id=ids[i] if ids and i < len(ids) else str(i + 1),
                        text=doc,
                        title=str(meta.get("title") or f"Document {i + 1}"),
                        url=url_parts[0] if url_parts else None,
                        domain=url_parts[2] if url_parts else str(meta.get("domain") or "workspace.local"),
                        published_at=meta.get("published_at"),
                        provider=str(meta.get("provider") or "workspace"),
                        score=round(score, 6),
                        metadata=meta,
                    ),
                )
            )
        scored.sort(key=lambda x: x[0], reverse=True)
        top = [r for _, r in scored[:top_k]]
        for idx, r in enumerate(top, start=1):
            r.citation_index = idx
        return top

    def answer(
        self,
        query: str,
        documents: list[str],
        top_k: int = 5,
        *,
        use_external: bool = False,
        provider: str = "auto",
        allowed_domains: list[str] | None = None,
        blocked_domains: list[str] | None = None,
    ) -> dict[str, Any]:
        combined_hits: list[SearchResult] = self.search(query, documents, top_k=top_k) if documents else []
        ext_status = "skipped"
        ext_provider = "workspace"
        duplicates_removed = 0
        invalid_urls_rejected = 0
        evidence_claims: list[EvidenceClaim] = []

        if use_external:
            ext_resp = execute_external_search(
                ExternalSearchRequest(
                    query=query,
                    top_k=top_k,
                    provider=provider,
                    allowed_domains=allowed_domains or [],
                    blocked_domains=blocked_domains or [],
                )
            )
            ext_status = ext_resp.provider_status
            ext_provider = ext_resp.provider_used or ext_resp.provider_status
            duplicates_removed += ext_resp.duplicates_removed
            invalid_urls_rejected += ext_resp.invalid_urls_rejected
            evidence_claims.extend(ext_resp.evidence)
            for er in ext_resp.results:
                combined_hits.append(
                    SearchResult(
                        id=er.id,
                        title=er.title,
                        text=er.snippet,
                        url=er.url,
                        domain=er.domain,
                        published_at=er.published_at,
                        provider=er.provider,
                        score=er.relevance_score,
                        metadata={
                            "canonical_url": er.canonical_url,
                            "metadata_missing": er.metadata_missing,
                            "source_type": "external",
                        },
                    )
                )

        combined_hits.sort(key=lambda h: h.score, reverse=True)
        final_hits = combined_hits[:top_k]
        for idx, h in enumerate(final_hits, start=1):
            h.citation_index = idx

        self._log(
            "tool.bm25_retriever",
            f"Ranked {len(final_hits)} result(s) (external_status={ext_status}, dups={duplicates_removed})",
        )
        if not final_hits:
            msg = (
                "No relevant workspace documents found and external web search provider is unavailable or unconfigured."
                if use_external and ext_status != "ok"
                else "No relevant documents were supplied or found for search."
            )
            return SearchOutput(
                query=query,
                answer=msg,
                provider_used=ext_provider,
                provider_status=ext_status,
                duplicates_removed=duplicates_removed,
                invalid_urls_rejected=invalid_urls_rejected,
            ).model_dump()

        context = "\n\n".join(
            f"[{h.citation_index}] {h.title} ({h.domain or 'workspace'}"
            f"{f', {h.published_at}' if h.published_at else ', date not reported'}) — {h.url or 'internal'}\n{h.text[:650]}"
            for h in final_hits
        )
        resp = self.llm_chat(
            [
                {
                    "role": "system",
                    "content": (
                        "Answer strictly using the numbered sources [1], [2], ... below. "
                        "Distinguish Retrieved Facts from Model Analysis. Never invent URLs or publication dates."
                    ),
                },
                {"role": "system", "content": f"Search results:\n{context}"},
                {"role": "user", "content": query},
            ]
        )

        citations = [
            {
                "index": h.citation_index,
                "id": h.id,
                "title": h.title,
                "url": h.url,
                "domain": h.domain,
                "published_at": h.published_at,
                "provider": h.provider,
                "relevance_score": h.score,
                "snippet": h.text[:280],
            }
            for h in final_hits
        ]

        return SearchOutput(
            query=query,
            answer=resp.content,
            provider_used=ext_provider,
            provider_status=ext_status,
            hits=[
                {
                    "index": h.citation_index,
                    "id": h.id,
                    "title": h.title,
                    "url": h.url,
                    "domain": h.domain,
                    "published_at": h.published_at,
                    "provider": h.provider,
                    "score": h.score,
                    "text": h.text[:260],
                }
                for h in final_hits
            ],
            evidence=[e.model_dump() for e in evidence_claims] if evidence_claims else [
                e.model_dump()
                for e in extract_evidence_claims(
                    query,
                    [],
                )
            ],
            citations=citations,
            duplicates_removed=duplicates_removed,
            invalid_urls_rejected=invalid_urls_rejected,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()


def create_agent(spec: AgentSpec | None = None) -> SearchAgent:
    return SearchAgent(spec=spec)


def run(query: str, documents: list[str] | None = None, top_k: int = 5) -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=query, documents=documents or [], top_k=top_k))
    return res.data if res.success else {"agent": "search-agent", "query": query, "answer": "", "hits": [], "error": res.error}
