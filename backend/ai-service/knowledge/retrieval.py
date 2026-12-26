"""Hybrid local retrieval engine (BM25 + Dense Qdrant when available + Milestone 4 ML reranker)."""

from __future__ import annotations

import math
import re
from collections import Counter

from knowledge.embedder import EmbeddingError, LocalEmbeddingEngine
from knowledge.qdrant_index import QdrantIndexManager
from knowledge.schemas import KnowledgeChunk, KnowledgeDocument, RetrievalHit, RetrievalResult
from local_engine.task_models import TaskModelRegistry, get_task_model_registry

_WORD_RE = re.compile(r"[a-z0-9_]{2,}")


def _bm25_scores(query: str, chunks: list[KnowledgeChunk]) -> dict[str, float]:
    q_terms = _WORD_RE.findall((query or "").lower())
    if not q_terms or not chunks:
        return {}

    docs_tokens = [_WORD_RE.findall(c.content.lower()) for c in chunks]
    avgdl = sum(len(t) for t in docs_tokens) / max(1, len(docs_tokens))
    df: Counter[str] = Counter()
    for tokens in docs_tokens:
        for term in set(tokens):
            df[term] += 1

    n_docs = len(chunks)
    k1, b = 1.5, 0.75
    scores: dict[str, float] = {}
    for chunk, tokens in zip(chunks, docs_tokens):
        tf = Counter(tokens)
        dl = len(tokens)
        s = 0.0
        for q in set(q_terms):
            if tf[q] == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[q] + 0.5) / (df[q] + 0.5))
            num = tf[q] * (k1 + 1.0)
            den = tf[q] + k1 * (1.0 - b + b * (dl / max(1.0, avgdl)))
            s += idf * (num / max(1e-6, den))
        if s > 0:
            scores[chunk.chunk_id] = s

    max_s = max(scores.values(), default=0.0)
    if max_s > 0:
        scores = {k: round(v / max_s, 4) for k, v in scores.items()}
    return scores


def retrieve_hybrid(
    *,
    query: str,
    organization_id: str,
    chunks: list[KnowledgeChunk],
    docs_by_id: dict[str, KnowledgeDocument],
    embedder: LocalEmbeddingEngine,
    qdrant: QdrantIndexManager,
    task_models: TaskModelRegistry | None = None,
    top_k: int = 5,
    document_id: str | None = None,
    dense_weight: float = 0.55,
    lexical_weight: float = 0.45,
) -> RetrievalResult:
    scoped_chunks = [
        c for c in chunks
        if c.organization_id == organization_id and (not document_id or c.document_id == document_id)
    ]
    chunk_by_id = {c.chunk_id: c for c in scoped_chunks}

    methods_executed: list[str] = []
    emb_health = embedder.get_health()
    dense_scores: dict[str, float] = {}
    limitation_note: str | None = None

    if emb_health.status == "READY":
        try:
            q_vec = embedder.embed([query])[0]
            q_hits = qdrant.search_vectors(
                organization_id=organization_id,
                query_vector=q_vec,
                top_k=max(top_k * 2, 10),
                document_id=document_id,
            )
            for item in q_hits:
                payload = item.get("payload") or {}
                cid = str(payload.get("chunk_id") or "")
                if cid in chunk_by_id:
                    dense_scores[cid] = round(max(0.0, float(item.get("score") or 0.0)), 4)
            methods_executed.append("dense_vector")
        except (EmbeddingError, Exception) as exc:
            limitation_note = f"Dense retrieval skipped: {exc}"
    else:
        limitation_note = emb_health.message

    bm25 = _bm25_scores(query, scoped_chunks)
    if bm25:
        methods_executed.append("bm25_lexical")

    # Combine candidates
    candidate_ids = set(dense_scores.keys()) | set(bm25.keys())
    scored_hits: list[RetrievalHit] = []
    for cid in candidate_ids:
        c = chunk_by_id[cid]
        d_score = dense_scores.get(cid, 0.0)
        l_score = bm25.get(cid, 0.0)
        if dense_scores:
            combined = round(dense_weight * d_score + lexical_weight * l_score, 4)
            method = "hybrid_dense_bm25" if l_score > 0 and d_score > 0 else ("dense_vector" if d_score > 0 else "bm25_lexical")
        else:
            combined = l_score
            method = "bm25_lexical"

        doc = docs_by_id.get(c.document_id)
        scored_hits.append(
            RetrievalHit(
                chunk_id=c.chunk_id,
                document_id=c.document_id,
                document_name=doc.filename if doc else str(c.source_metadata.get("document_name", "unknown")),
                content=c.content,
                score=combined,
                retrieval_method=method,
                page_number=c.page_number,
                section_heading=c.section_heading,
                source_metadata=c.source_metadata,
            )
        )

    scored_hits.sort(key=lambda h: h.score, reverse=True)
    top_candidates = scored_hits[: max(top_k * 2, top_k)]

    # Optional Milestone 4 trained retrieval_ranker reranking
    reg = task_models or get_task_model_registry()
    try:
        if top_candidates:
            reranked = reg.rank_documents(query, [h.content for h in top_candidates])
            score_by_idx = {r["index"]: float(r["score"]) for r in reranked}
            for i, h in enumerate(top_candidates):
                ml_s = score_by_idx.get(i, 0.0)
                h.score = round(0.65 * h.score + 0.35 * ml_s, 4)
            top_candidates.sort(key=lambda h: h.score, reverse=True)
            methods_executed.append("ml_reranker")
    except Exception:
        pass

    return RetrievalResult(
        query=query,
        organization_id=organization_id,
        hits=top_candidates[:top_k],
        methods_executed=methods_executed,
        embedding_status=emb_health.status,  # type: ignore[arg-type]
        lexical_fallback_used=("dense_vector" not in methods_executed),
        limitation_note=limitation_note,
    )
