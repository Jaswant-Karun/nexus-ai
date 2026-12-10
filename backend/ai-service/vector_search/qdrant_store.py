"""Qdrant vector store integration over REST HTTP + unified embeddings, BM25 fusion, reranking, OCR, and cited QA."""

from __future__ import annotations

import base64
import math
import os
import re
import shutil
import subprocess
import tempfile
import uuid
from collections import Counter
from typing import Any

import httpx

from embeddings.openai_embedder import embed_texts_detailed
from providers.base import ProviderError
from providers.client import complete as gateway_complete
from reranking.reranker import rerank_with_cohere, rerank_with_cross_encoder
from schemas.reranking import CrossEncoderRerankRequest, RerankRequest
from schemas.vector_search import (
    DeleteRequest,
    HybridSearchRequest,
    IndexRequest,
    IndexResponse,
    OcrExtractRequest,
    OcrExtractResponse,
    RagAnswerRequest,
    RagAnswerResponse,
    SearchHit,
    SearchRequest,
    SearchResponse,
)

_STOP_WORDS = {"the", "and", "for", "with", "from", "that", "this", "into", "what", "when", "where", "which"}


def _qdrant_base_url() -> str:
    return os.getenv("QDRANT_URL", "http://127.0.0.1:6333").strip().rstrip("/")


def _qdrant_headers() -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    key = os.getenv("QDRANT_API_KEY", "").strip()
    if key:
        headers["api-key"] = key
    return headers


def _qdrant_request(
    method: str,
    path: str,
    *,
    json_body: dict[str, Any] | None = None,
    timeout_s: float = 15.0,
) -> httpx.Response:
    url = f"{_qdrant_base_url()}{path}"
    try:
        with httpx.Client(timeout=timeout_s) as client:
            return client.request(method, url, headers=_qdrant_headers(), json=json_body)
    except httpx.HTTPError as exc:
        raise ProviderError(
            503,
            f"Qdrant vector store unreachable at {_qdrant_base_url()}: {exc}",
            provider="qdrant",
            reason="connection",
        ) from exc


def _ensure_collection(collection: str, dim: int) -> None:
    res = _qdrant_request("GET", f"/collections/{collection}")
    if res.status_code == 200:
        info = (res.json().get("result") or {}).get("config", {}).get("params", {}).get("vectors")
        existing_size = info.get("size") if isinstance(info, dict) else None
        if isinstance(existing_size, int) and existing_size == dim:
            return
        if isinstance(existing_size, int) and existing_size != dim:
            raise ValueError(
                f"Qdrant collection '{collection}' vector dimension mismatch (existing={existing_size}, new={dim})."
            )
        return
    if res.status_code != 404:
        raise RuntimeError(f"Qdrant collection check failed (HTTP {res.status_code}): {res.text[:300]}")

    create_res = _qdrant_request(
        "PUT",
        f"/collections/{collection}",
        json_body={"vectors": {"size": dim, "distance": "Cosine"}},
    )
    if create_res.status_code >= 400:
        raise RuntimeError(f"Qdrant collection create failed (HTTP {create_res.status_code}): {create_res.text[:300]}")


def _build_qdrant_filter(filters: dict[str, Any] | None) -> dict[str, Any] | None:
    if not filters:
        return None
    must = [{"key": k, "match": {"value": v}} for k, v in filters.items() if v is not None]
    return {"must": must} if must else None


def _tokenize(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]{2,}", text.lower()) if t not in _STOP_WORDS]


def _bm25_scores(query: str, docs: list[str]) -> list[float]:
    q_terms = _tokenize(query)
    if not q_terms or not docs:
        return [0.0 for _ in docs]
    doc_tokens = [_tokenize(d) for d in docs]
    avg_len = max(sum(len(dt) for dt in doc_tokens) / max(len(docs), 1), 1.0)
    df: Counter[str] = Counter()
    for dt in doc_tokens:
        for term in set(dt):
            df[term] += 1

    k1 = 1.2
    b = 0.75
    scores: list[float] = []
    n_docs = len(docs)
    max_possible = 0.0
    for term in set(q_terms):
        idf = math.log(1.0 + (n_docs - df[term] + 0.5) / (df[term] + 0.5))
        max_possible += idf * (k1 + 1.0)

    for dt in doc_tokens:
        counts = Counter(dt)
        dl = max(len(dt), 1)
        raw = 0.0
        for term in set(q_terms):
            tf = counts.get(term, 0)
            if tf == 0:
                continue
            idf = math.log(1.0 + (n_docs - df[term] + 0.5) / (df[term] + 0.5))
            raw += idf * ((tf * (k1 + 1.0)) / (tf + k1 * (1.0 - b + b * (dl / avg_len))))
        scores.append(min(1.0, raw / max(max_possible, 1e-6)))
    return scores


def index_documents(req: IndexRequest) -> IndexResponse:
    if not req.documents:
        return IndexResponse(collection=req.collection, indexed=0, failed=0, ids=[])

    ids = req.ids or [str(uuid.uuid4()) for _ in req.documents]
    if len(ids) != len(req.documents):
        raise ValueError("ids length must match documents length.")

    vectors, _tokens, model_used, provider_used = embed_texts_detailed(
        req.documents,
        model=req.embed_model or "auto",
        normalize=True,
    )
    dim = len(vectors[0]) if vectors and vectors[0] else 0
    if dim <= 0:
        raise RuntimeError("Embedding provider returned zero-dimension vectors.")

    _ensure_collection(req.collection, dim)
    metadata_list = req.metadata if len(req.metadata) == len(req.documents) else [{} for _ in req.documents]

    points = [
        {
            "id": ids[i],
            "vector": vectors[i],
            "payload": {"text": req.documents[i], **metadata_list[i]},
        }
        for i in range(len(req.documents))
    ]
    upsert_res = _qdrant_request(
        "PUT",
        f"/collections/{req.collection}/points?wait=true",
        json_body={"points": points},
        timeout_s=30.0,
    )
    if upsert_res.status_code >= 400:
        raise RuntimeError(f"Qdrant upsert failed (HTTP {upsert_res.status_code}): {upsert_res.text[:300]}")

    return IndexResponse(
        collection=req.collection,
        indexed=len(points),
        failed=0,
        ids=ids,
        model_used=model_used,
        provider_used=provider_used,
        dimensions=dim,
    )


def search_documents(req: SearchRequest) -> SearchResponse:
    vectors, _tokens, model_used, provider_used = embed_texts_detailed(
        [req.query],
        model=req.embed_model or "auto",
        normalize=True,
    )
    q_vec = vectors[0]
    search_payload: dict[str, Any] = {
        "vector": q_vec,
        "limit": req.top_k,
        "with_payload": True,
    }
    if req.score_threshold > 0:
        search_payload["score_threshold"] = req.score_threshold
    q_filter = _build_qdrant_filter(req.filters)
    if q_filter:
        search_payload["filter"] = q_filter

    res = _qdrant_request(
        "POST",
        f"/collections/{req.collection}/points/search",
        json_body=search_payload,
    )
    if res.status_code == 404:
        return SearchResponse(
            query=req.query,
            collection=req.collection,
            hits=[],
            total=0,
            model_used=model_used,
            provider_used=provider_used,
        )
    if res.status_code >= 400:
        raise RuntimeError(f"Qdrant search failed (HTTP {res.status_code}): {res.text[:300]}")

    raw_hits = res.json().get("result") or []
    results = [
        SearchHit(
            id=str(h.get("id", "")),
            score=round(float(h.get("score") or 0.0), 6),
            text=str((h.get("payload") or {}).get("text", "")),
            metadata={k: v for k, v in (h.get("payload") or {}).items() if k != "text"},
        )
        for h in raw_hits
    ]
    return SearchResponse(
        query=req.query,
        collection=req.collection,
        hits=results,
        total=len(results),
        model_used=model_used,
        provider_used=provider_used,
    )


def hybrid_search(req: HybridSearchRequest) -> SearchResponse:
    """Combine dense vector similarity with BM25 lexical scoring and optional reranking."""
    candidate_k = min(50, max(req.top_k * 4, 10))
    vec_req = SearchRequest(
        collection=req.collection,
        query=req.query,
        top_k=candidate_k,
        embed_model=req.embed_model or "auto",
        filters=req.filters,
    )
    vec_results = search_documents(vec_req)
    if not vec_results.hits:
        return vec_results

    docs = [h.text for h in vec_results.hits]
    bm25 = _bm25_scores(req.query, docs)
    rescored: list[SearchHit] = []
    for i, hit in enumerate(vec_results.hits):
        fused = req.vector_weight * hit.score + req.bm25_weight * bm25[i]
        meta = dict(hit.metadata)
        meta["semantic_score"] = round(hit.score, 4)
        meta["bm25_score"] = round(bm25[i], 4)
        if fused >= req.score_threshold:
            rescored.append(
                SearchHit(id=hit.id, score=round(fused, 6), text=hit.text, metadata=meta)
            )

    rescored.sort(key=lambda h: h.score, reverse=True)
    reranked = False
    if req.rerank and rescored:
        candidates = rescored[: min(len(rescored), max(req.top_k * 2, 8))]
        if os.getenv("COHERE_API_KEY", "").strip():
            rr = rerank_with_cohere(
                RerankRequest(
                    query=req.query,
                    documents=[c.text for c in candidates],
                    top_k=min(req.top_k, len(candidates)),
                    model=req.rerank_model or "rerank-english-v3.0",
                )
            )
        else:
            rr = rerank_with_cross_encoder(
                CrossEncoderRerankRequest(
                    query=req.query,
                    documents=[c.text for c in candidates],
                    top_k=min(req.top_k, len(candidates)),
                )
            )
        reranked_hits: list[SearchHit] = []
        for item in rr.results:
            orig = candidates[item.index]
            meta = dict(orig.metadata)
            meta["rerank_score"] = round(float(item.relevance_score), 4)
            blended = round(0.5 * orig.score + 0.5 * float(item.relevance_score), 6)
            reranked_hits.append(SearchHit(id=orig.id, score=blended, text=orig.text, metadata=meta))
        rescored = reranked_hits
        reranked = True

    top_hits = rescored[: req.top_k]
    return SearchResponse(
        query=req.query,
        collection=req.collection,
        hits=top_hits,
        total=len(top_hits),
        model_used=vec_results.model_used,
        provider_used=vec_results.provider_used,
        reranked=reranked,
    )


def delete_documents(req: DeleteRequest) -> dict[str, Any]:
    body: dict[str, Any]
    if req.filter_key and req.filter_value is not None:
        body = {"filter": {"must": [{"key": req.filter_key, "match": {"value": req.filter_value}}]}}
    elif req.ids:
        body = {"points": req.ids}
    else:
        return {"deleted": 0, "collection": req.collection}

    res = _qdrant_request(
        "POST",
        f"/collections/{req.collection}/points/delete?wait=true",
        json_body=body,
    )
    if res.status_code == 404:
        return {"deleted": 0, "collection": req.collection, "status": "collection_not_found"}
    if res.status_code >= 400:
        raise RuntimeError(f"Qdrant delete failed (HTTP {res.status_code}): {res.text[:300]}")
    return {
        "deleted": len(req.ids) if req.ids else 1,
        "collection": req.collection,
        "status": "deleted",
    }


def extract_ocr_text(req: OcrExtractRequest) -> OcrExtractResponse:
    """Run local Tesseract OCR when available; otherwise return explicit unavailability (never fabricated text)."""
    raw_b64 = req.content_base64.split(",")[-1]
    raw_bytes = base64.b64decode(raw_b64, validate=True)

    tesseract_bin = os.getenv("TESSERACT_PATH", "").strip() or shutil.which("tesseract")
    if tesseract_bin:
        suffix = os.path.splitext(req.filename)[1] or ".png"
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name
        try:
            proc = subprocess.run(
                [tesseract_bin, tmp_path, "stdout"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            extracted = (proc.stdout or "").strip()
            if proc.returncode == 0 and extracted:
                return OcrExtractResponse(
                    text=extracted,
                    ocr_engine="tesseract",
                    ocr_used=True,
                    notes="Extracted text using local Tesseract OCR.",
                )
        finally:
            try:
                os.remove(tmp_path)
            except OSError:
                pass

    try:
        import pytesseract  # type: ignore[import-not-found]
        from PIL import Image
        import io

        img = Image.open(io.BytesIO(raw_bytes))
        extracted = pytesseract.image_to_string(img).strip()
        if extracted:
            return OcrExtractResponse(
                text=extracted,
                ocr_engine="pytesseract",
                ocr_used=True,
                notes="Extracted text using pytesseract.",
            )
    except Exception:
        pass

    return OcrExtractResponse(
        text="",
        ocr_engine="none",
        ocr_used=False,
        notes="OCR engine not configured or yielded empty text (install tesseract/pytesseract or configure vision OCR).",
    )


def answer_with_citations(req: RagAnswerRequest) -> RagAnswerResponse:
    """Generate a strictly evidence-grounded answer citing passage numbers [1], [2], ...; never fabricate citations."""
    relevant = [p for p in req.passages if p.text.strip() and p.score >= req.min_score]
    if not relevant:
        return RagAnswerResponse(
            query=req.query,
            answer="No sufficiently relevant evidence was found in the indexed documents to answer this question reliably.",
            grounded=False,
            citations_used=[],
            model_used="none",
            provider_used="none",
        )

    evidence_block = "\n\n".join(
        f"[{i + 1}] {p.title} (chunk {p.chunk_index if p.chunk_index is not None else 0}, score={p.score:.3f}):\n{p.text[:1400]}"
        for i, p in enumerate(relevant[:8])
    )
    resp = gateway_complete(
        [
            {
                "role": "system",
                "content": (
                    "You are a precision RAG analyst. Answer the user's question ONLY using the numbered evidence passages below. "
                    "Cite supporting passages inline using [1], [2], etc. If the passages do not answer part of the question, "
                    "state clearly what is missing instead of inventing facts or citations."
                ),
            },
            {
                "role": "user",
                "content": f"Question: {req.query}\n\nEvidence Passages:\n{evidence_block}",
            },
        ],
        model=req.model or "auto",
        temperature=0.2,
        task_type="general",
    )

    cited_indices = {
        int(m)
        for m in re.findall(r"\[(\d+)\]", resp.content or "")
        if 1 <= int(m) <= len(relevant[:8])
    }
    used = [relevant[i - 1] for i in sorted(cited_indices)] or relevant[: min(3, len(relevant))]
    return RagAnswerResponse(
        query=req.query,
        answer=(resp.content or "").strip(),
        grounded=True,
        citations_used=used,
        model_used=resp.model,
        provider_used=resp.provider,
    )
