"""Persistent Document Intelligence & Hybrid RAG Service (SQLite + PostgreSQL + Qdrant + Unified Embeddings)."""

from __future__ import annotations

import base64
import csv
import hashlib
import io
import json
import math
import os
import re
import sqlite3
import sys
import threading
from collections import Counter
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

_REPO_ROOT = Path(__file__).resolve().parents[3]
_AI_SERVICE_DIR = _REPO_ROOT / "backend" / "ai-service"
if str(_AI_SERVICE_DIR) not in sys.path:
    sys.path.append(str(_AI_SERVICE_DIR))

from schemas.documents import (
    DocumentIngestRequest,
    DocumentIngestResponse,
    DocumentSummary,
    RagQaRequest,
    RagQaResponse,
    RetrievalResult,
)

_CHUNK_SIZE = 900
_CHUNK_OVERLAP = 120
_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_rag.db"
_LOCK = threading.RLock()
_STOP_WORDS = {"the", "and", "for", "with", "from", "that", "this", "into", "what", "when", "where", "which"}

MAX_UPLOAD_BYTES = int(os.getenv("MAX_DOCUMENT_BYTES", str(25 * 1024 * 1024)))
ALLOWED_EXTS = {".pdf", ".docx", ".txt", ".md", ".markdown", ".csv", ".json", ".png", ".jpg", ".jpeg", ".webp"}


def _db_path() -> Path:
    configured = os.getenv("RAG_SQLITE_PATH", "").strip()
    return Path(configured) if configured else _DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS rag_documents (
            document_id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            source TEXT NOT NULL,
            organization_id TEXT NOT NULL DEFAULT 'default',
            chunk_count INTEGER NOT NULL DEFAULT 0,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'INDEXED',
            ocr_used INTEGER NOT NULL DEFAULT 0,
            vector_backend TEXT NOT NULL DEFAULT 'persistent_bm25',
            error_message TEXT,
            metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS rag_chunks (
            chunk_id TEXT PRIMARY KEY,
            vector_id TEXT NOT NULL,
            document_id TEXT NOT NULL REFERENCES rag_documents(document_id) ON DELETE CASCADE,
            organization_id TEXT NOT NULL DEFAULT 'default',
            chunk_index INTEGER NOT NULL,
            source TEXT NOT NULL,
            text TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rag_docs_org ON rag_documents (organization_id, created_at DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rag_chunks_org ON rag_chunks (organization_id, document_id, chunk_index)")
    conn.commit()
    return conn


def _vector_uuid(document_id: str, chunk_index: int) -> str:
    h = hashlib.sha256(f"{document_id}:{chunk_index}".encode()).hexdigest()
    return f"{h[:8]}-{h[8:12]}-4{h[13:16]}-{((int(h[16:18], 16) & 0x3F) | 0x80):02x}{h[18:20]}-{h[20:32]}"


def _clean_text(content: str) -> str:
    text = content.replace("\u0000", "").replace("\r\n", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _chunk_text(content: str) -> list[str]:
    cleaned = _clean_text(content)
    if not cleaned:
        return []
    if len(cleaned) <= _CHUNK_SIZE:
        return [cleaned]
    step = max(100, _CHUNK_SIZE - _CHUNK_OVERLAP)
    return [cleaned[start : start + _CHUNK_SIZE].strip() for start in range(0, len(cleaned), step) if cleaned[start : start + _CHUNK_SIZE].strip()]


def _terms(value: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]{2,}", value.lower()) if t not in _STOP_WORDS]


def scan_file_bytes(filename: str, mime_type: str, data: bytes) -> tuple[bool, str]:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTS:
        return False, f"Unsupported file extension '{ext}'. Allowed: PDF, DOCX, TXT, Markdown, CSV, JSON."
    if not data:
        return False, "Uploaded file is empty."
    if len(data) > MAX_UPLOAD_BYTES:
        return False, f"File exceeds max size of {MAX_UPLOAD_BYTES / (1024 * 1024):.1f} MB."

    head = data[:4096]
    latin = data[:524288].decode("latin1", errors="ignore")
    if "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*" in latin:
        return False, "EICAR malware test signature detected."
    if head.startswith(b"MZ") or head.startswith(b"\x7fELF"):
        return False, "Executable binary header detected and rejected."

    if ext == ".pdf" and b"%PDF" not in data[:16]:
        return False, "Invalid PDF signature."
    if ext == ".docx" and not data.startswith(b"PK"):
        return False, "Invalid DOCX container."
    if ext == ".json":
        try:
            json.loads(data.decode("utf-8"))
        except Exception as exc:
            return False, f"Invalid JSON payload: {exc}"
    return True, "clean"


def extract_text_from_bytes(filename: str, mime_type: str, data: bytes) -> tuple[str, bool, dict[str, Any]]:
    ext = Path(filename).suffix.lower()
    meta: dict[str, Any] = {"format": ext.lstrip(".") or mime_type, "size_bytes": len(data)}
    ocr_used = False

    if ext == ".pdf" or mime_type == "application/pdf":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages]
        raw = "\n\n".join(pages)
        meta["page_count"] = len(reader.pages)
        if not _clean_text(raw):
            ocr = _try_ocr_via_ai_service(filename, mime_type, data)
            if ocr.get("ocr_used") and ocr.get("text"):
                raw = ocr["text"]
                ocr_used = True
                meta["ocr_engine"] = ocr.get("ocr_engine", "tesseract")
        return _clean_text(raw), ocr_used, meta

    if ext == ".docx" or mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        from docx import Document

        doc = Document(io.BytesIO(data))
        raw = "\n".join(p.text for p in doc.paragraphs if p.text.strip())
        meta["paragraph_count"] = len(doc.paragraphs)
        return _clean_text(raw), False, meta

    if ext == ".csv" or mime_type == "text/csv":
        decoded = data.decode("utf-8", errors="replace")
        rows = list(csv.reader(io.StringIO(decoded)))
        if not rows:
            return "", False, meta
        headers = rows[0]
        lines = [f"Columns: {' | '.join(headers)}"]
        for i, row in enumerate(rows[1:], start=1):
            pairs = [f"{headers[j] if j < len(headers) else f'col_{j+1}'}: {val}" for j, val in enumerate(row)]
            lines.append(f"Row {i}: {'; '.join(pairs)}")
        meta["row_count"] = len(rows) - 1
        meta["headers"] = headers
        return _clean_text("\n".join(lines)), False, meta

    if ext == ".json" or mime_type == "application/json":
        parsed = json.loads(data.decode("utf-8"))
        lines: list[str] = []

        def _walk(val: Any, prefix: str = "") -> None:
            if isinstance(val, dict):
                for k, v in val.items():
                    _walk(v, f"{prefix}.{k}" if prefix else str(k))
            elif isinstance(val, list):
                for idx, v in enumerate(val[:400]):
                    _walk(v, f"{prefix}[{idx}]")
            elif val is not None:
                lines.append(f"{prefix}: {val}" if prefix else str(val))

        _walk(parsed)
        return _clean_text("\n".join(lines)), False, meta

    if ext in {".png", ".jpg", ".jpeg", ".webp"} or mime_type.startswith("image/"):
        ocr = _try_ocr_via_ai_service(filename, mime_type, data)
        if ocr.get("ocr_used") and ocr.get("text"):
            ocr_used = True
            meta["ocr_engine"] = ocr.get("ocr_engine", "tesseract")
            return _clean_text(ocr["text"]), True, meta
        return "", False, meta

    return _clean_text(data.decode("utf-8", errors="replace")), False, meta


def _ai_service_url() -> str:
    return os.getenv("AI_SERVICE_URL", "").strip().rstrip("/")


def _try_ocr_via_ai_service(filename: str, mime_type: str, data: bytes) -> dict[str, Any]:
    ai_url = _ai_service_url()
    if not ai_url:
        return {}
    try:
        resp = httpx.post(
            f"{ai_url}/api/v1/vector-search/ocr",
            json={
                "filename": filename,
                "mime_type": mime_type,
                "content_base64": base64.b64encode(data).decode("ascii"),
            },
            timeout=15.0,
        )
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        pass
    return {}


def _try_qdrant_index(
    *,
    organization_id: str,
    document_id: str,
    source: str,
    mime_type: str,
    chunks: list[str],
    vector_ids: list[str],
) -> tuple[bool, dict[str, Any]]:
    ai_url = _ai_service_url()
    if not ai_url or os.getenv("DISABLE_RAG_VECTOR_SYNC") == "1":
        return False, {}
    try:
        resp = httpx.post(
            f"{ai_url}/api/v1/vector-search/index",
            json={
                "collection": f"nexus_docs_{organization_id}",
                "documents": chunks,
                "ids": vector_ids,
                "embed_model": "auto",
                "metadata": [
                    {
                        "organizationId": organization_id,
                        "documentId": document_id,
                        "title": source,
                        "mimeType": mime_type,
                        "chunkIndex": i,
                    }
                    for i in range(len(chunks))
                ],
            },
            timeout=20.0,
        )
        if resp.status_code == 200:
            return True, resp.json()
    except Exception:
        pass
    return False, {}


def _try_qdrant_delete(organization_id: str, document_id: str, vector_ids: list[str]) -> None:
    ai_url = _ai_service_url()
    if not ai_url:
        return
    try:
        httpx.post(
            f"{ai_url}/api/v1/vector-search/delete",
            json={
                "collection": f"nexus_docs_{organization_id}",
                "ids": vector_ids,
                "filter_key": "documentId",
                "filter_value": document_id,
            },
            timeout=8.0,
        )
    except Exception:
        pass


def ingest_document(request: DocumentIngestRequest, *, ocr_used: bool = False, extra_meta: dict[str, Any] | None = None) -> DocumentIngestResponse:
    document_id = f"doc_{uuid4().hex[:12]}"
    cleaned = _clean_text(request.content)
    parts = _chunk_text(cleaned)
    source = request.source or request.name
    now_iso = datetime.now(UTC).isoformat()
    vector_ids = [_vector_uuid(document_id, idx) for idx in range(len(parts))]

    synced, sync_meta = _try_qdrant_index(
        organization_id=request.organization_id,
        document_id=document_id,
        source=source,
        mime_type=request.mime_type,
        chunks=parts,
        vector_ids=vector_ids,
    )
    vector_backend = "qdrant" if synced else "persistent_bm25"
    meta = {**(extra_meta or {}), **sync_meta}

    with _LOCK, closing(_connect()) as conn:
        conn.execute(
            """
            INSERT INTO rag_documents
                (document_id, name, mime_type, source, organization_id, chunk_count, size_bytes, status, ocr_used, vector_backend, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                document_id,
                request.name,
                request.mime_type,
                source,
                request.organization_id,
                len(parts),
                len(cleaned.encode("utf-8")),
                "indexed",
                1 if ocr_used else 0,
                vector_backend,
                json.dumps(meta),
                now_iso,
            ),
        )
        conn.executemany(
            """
            INSERT INTO rag_chunks (chunk_id, vector_id, document_id, organization_id, chunk_index, source, text, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    f"{document_id}_{idx:04d}",
                    vector_ids[idx],
                    document_id,
                    request.organization_id,
                    idx,
                    source,
                    part,
                    now_iso,
                )
                for idx, part in enumerate(parts)
            ],
        )
        conn.commit()

    return DocumentIngestResponse(
        document_id=document_id,
        name=request.name,
        chunk_count=len(parts),
        characters=len(cleaned),
        status="indexed",
        vector_backend=vector_backend,
        ocr_used=ocr_used,
        metadata=meta,
    )


def ingest_uploaded_file(
    filename: str,
    mime_type: str,
    data: bytes,
    *,
    organization_id: str = "default",
) -> DocumentIngestResponse:
    ok, reason = scan_file_bytes(filename, mime_type, data)
    if not ok:
        raise ValueError(reason)
    extracted, ocr_used, meta = extract_text_from_bytes(filename, mime_type, data)
    if not extracted:
        raise ValueError("No extractable text found in uploaded document.")
    return ingest_document(
        DocumentIngestRequest(
            name=Path(filename).name,
            content=extracted,
            mime_type=mime_type,
            source=Path(filename).name,
            organization_id=organization_id,
        ),
        ocr_used=ocr_used,
        extra_meta=meta,
    )


def list_documents(organization_id: str | None = None, limit: int = 50) -> list[DocumentSummary]:
    with _LOCK, closing(_connect()) as conn:
        if organization_id:
            rows = conn.execute(
                "SELECT * FROM rag_documents WHERE organization_id = ? ORDER BY created_at DESC LIMIT ?",
                (organization_id, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM rag_documents ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [
        DocumentSummary(
            document_id=str(r["document_id"]),
            name=str(r["name"]),
            mime_type=str(r["mime_type"]),
            source=str(r["source"]),
            organization_id=str(r["organization_id"]),
            chunk_count=int(r["chunk_count"]),
            size_bytes=int(r["size_bytes"]),
            status=str(r["status"]),
            ocr_used=bool(r["ocr_used"]),
            vector_backend=str(r["vector_backend"]),
            error_message=r["error_message"],
            created_at=str(r["created_at"]),
        )
        for r in rows
    ]


def delete_document(document_id: str, organization_id: str | None = None) -> bool:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT document_id, organization_id FROM rag_documents WHERE document_id = ?",
            (document_id,),
        ).fetchone()
        if not row:
            return False
        if organization_id and str(row["organization_id"]) != organization_id:
            return False
        org_id = str(row["organization_id"])
        vec_rows = conn.execute("SELECT vector_id FROM rag_chunks WHERE document_id = ?", (document_id,)).fetchall()
        vec_ids = [str(v["vector_id"]) for v in vec_rows]
        conn.execute("DELETE FROM rag_chunks WHERE document_id = ?", (document_id,))
        conn.execute("DELETE FROM rag_documents WHERE document_id = ?", (document_id,))
        conn.commit()

    _try_qdrant_delete(org_id, document_id, vec_ids)
    return True


def _bm25_rank(query: str, rows: list[sqlite3.Row]) -> list[RetrievalResult]:
    q_terms = _terms(query)
    if not q_terms or not rows:
        return []
    docs_tokens = [_terms(str(r["text"])) for r in rows]
    avg_dl = max(sum(len(dt) for dt in docs_tokens) / max(len(rows), 1), 1.0)
    n_docs = len(rows)
    df: Counter[str] = Counter()
    for dt in docs_tokens:
        for t in set(dt):
            df[t] += 1

    k1 = 1.2
    b = 0.75
    max_possible = sum(math.log(1.0 + (n_docs - df[t] + 0.5) / (df[t] + 0.5)) * (k1 + 1.0) for t in set(q_terms))
    hits: list[RetrievalResult] = []
    for row, dt in zip(rows, docs_tokens):
        counts = Counter(dt)
        matched = sum(1 for t in set(q_terms) if counts.get(t, 0) > 0)
        if matched == 0:
            continue
        dl = max(len(dt), 1)
        raw = sum(
            math.log(1.0 + (n_docs - df[t] + 0.5) / (df[t] + 0.5))
            * ((counts[t] * (k1 + 1.0)) / (counts[t] + k1 * (1.0 - b + b * (dl / avg_dl))))
            for t in set(q_terms)
            if counts.get(t, 0) > 0
        )
        score = round(min(1.0, (0.65 * (raw / max(max_possible, 1e-6))) + (0.35 * (matched / len(set(q_terms))))), 4)
        hits.append(
            RetrievalResult(
                chunk_id=str(row["chunk_id"]),
                document_id=str(row["document_id"]),
                text=str(row["text"]),
                source=str(row["source"]),
                relevance=score,
                chunk_index=int(row["chunk_index"]),
                lexical_score=score,
            )
        )
    return hits


def search_documents(
    query: str,
    limit: int = 5,
    *,
    organization_id: str = "default",
    mode: str = "hybrid",
    min_score: float = 0.14,
    rerank: bool = False,
) -> list[RetrievalResult]:
    q_clean = query.strip()
    if not q_clean:
        return []

    by_key: dict[str, RetrievalResult] = {}

    # 1. Try Qdrant vector / hybrid search via AI Service when configured
    ai_url = _ai_service_url()
    if mode != "keyword" and ai_url and os.getenv("DISABLE_RAG_VECTOR_SYNC") != "1":
        endpoint = "/api/v1/vector-search/search" if mode == "semantic" else "/api/v1/vector-search/hybrid-search"
        try:
            resp = httpx.post(
                f"{ai_url}{endpoint}",
                json={
                    "collection": f"nexus_docs_{organization_id}",
                    "query": q_clean,
                    "top_k": limit * 2,
                    "filters": {"organizationId": organization_id},
                    "embed_model": "auto",
                    **({"rerank": rerank} if mode == "hybrid" else {}),
                },
                timeout=8.0,
            )
            if resp.status_code == 200:
                for h in resp.json().get("hits", []):
                    meta = h.get("metadata") or {}
                    key = f"{meta.get('documentId', '')}:{meta.get('chunkIndex', 0)}"
                    sc = float(h.get("score") or 0.0)
                    by_key[key] = RetrievalResult(
                        chunk_id=str(h.get("id", "")),
                        document_id=str(meta.get("documentId", "")),
                        text=str(h.get("text", "")),
                        source=str(meta.get("title", meta.get("source", "Document"))),
                        relevance=round(sc, 4),
                        chunk_index=int(meta.get("chunkIndex", 0)),
                        semantic_score=round(float(meta.get("semantic_score", sc)), 4),
                        lexical_score=round(float(meta.get("bm25_score", 0.0)), 4),
                        rerank_score=float(meta["rerank_score"]) if "rerank_score" in meta else None,
                    )
        except Exception:
            pass

    # 2. Persistent SQLite BM25 retrieval (also supports multi-org / default)
    if mode != "semantic":
        with _LOCK, closing(_connect()) as conn:
            rows = conn.execute(
                "SELECT chunk_id, vector_id, document_id, chunk_index, source, text FROM rag_chunks WHERE organization_id = ?",
                (organization_id,),
            ).fetchall()
            if not rows and organization_id != "default":
                rows = conn.execute(
                    "SELECT chunk_id, vector_id, document_id, chunk_index, source, text FROM rag_chunks"
                ).fetchall()
        for hit in _bm25_rank(q_clean, rows):
            key = f"{hit.document_id}:{hit.chunk_index}"
            if key in by_key:
                existing = by_key[key]
                blended_lex = max(existing.lexical_score, hit.lexical_score)
                existing.lexical_score = blended_lex
                existing.relevance = round(0.65 * existing.semantic_score + 0.35 * blended_lex, 4)
            else:
                by_key[key] = hit

    ranked = sorted(
        (h for h in by_key.values() if h.relevance >= min_score),
        key=lambda r: r.relevance,
        reverse=True,
    )
    return ranked[:limit]


def answer_rag_question(req: RagQaRequest) -> RagQaResponse:
    hits = search_documents(
        req.query,
        limit=req.limit,
        organization_id=req.organization_id,
        mode=req.mode,
        min_score=req.min_score,
        rerank=req.rerank,
    )
    if not hits:
        return RagQaResponse(
            query=req.query,
            answer="No relevant indexed documents were found to answer this question reliably.",
            grounded=False,
            citations=[],
            model_used="none",
            provider_used="none",
            retrieval_mode=req.mode,
            reranked=req.rerank,
        )

    from providers.client import complete as gateway_complete

    evidence = "\n\n".join(
        f"[{i + 1}] {h.source} (chunk #{h.chunk_index}, relevance={h.relevance:.2f}):\n{h.text}"
        for i, h in enumerate(hits)
    )
    resp = gateway_complete(
        [
            {
                "role": "system",
                "content": (
                    "Answer the question strictly using ONLY the numbered evidence passages provided. "
                    "Attach inline citations [1], [2], etc. Do not invent facts or cite missing passages."
                ),
            },
            {"role": "user", "content": f"Question: {req.query}\n\nEvidence:\n{evidence}"},
        ],
        model=req.model or "auto",
        temperature=0.2,
    )
    cited = {int(m) for m in re.findall(r"\[(\d+)\]", resp.content or "") if 1 <= int(m) <= len(hits)}
    used = [hits[i - 1] for i in sorted(cited)] or hits[: min(3, len(hits))]
    return RagQaResponse(
        query=req.query,
        answer=(resp.content or "").strip(),
        grounded=True,
        citations=used,
        model_used=resp.model,
        provider_used=resp.provider,
        retrieval_mode=req.mode,
        reranked=req.rerank,
    )
