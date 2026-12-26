"""Router — NEXUS Local RAG and Knowledge Engine (/api/v1/knowledge)."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

_PROJECT_ROOT = Path(__file__).resolve().parents[3]
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))
_AGENTS_DIR = _PROJECT_ROOT / "agents"
if str(_AGENTS_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENTS_DIR))
import agents as _agents_pkg  # noqa: E402
if str(_AGENTS_DIR) not in _agents_pkg.__path__:
    _agents_pkg.__path__.append(str(_AGENTS_DIR))

from knowledge.engine import KnowledgeAccessError, get_knowledge_engine  # noqa: E402
from knowledge.ingestion import DocumentIngestionError  # noqa: E402
from knowledge.schemas import ChunkStrategy  # noqa: E402

router = APIRouter(prefix="/knowledge", tags=["Knowledge"])


class KnowledgeSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    top_k: int = Field(default=5, ge=1, le=25)
    document_id: str | None = None


@router.get("/health", summary="Check Local RAG embedding, Qdrant, and lexical retrieval health")
def knowledge_health() -> dict[str, Any]:
    eng = get_knowledge_engine()
    emb = eng.embedder.get_health()
    qd = eng.qdrant.health()
    return {
        "status": "healthy" if qd.get("reachable") else "degraded",
        "embedding_status": emb.status,
        "embedding_model": emb.model_name,
        "lexical_fallback_available": True,
        "qdrant": qd,
    }


@router.get("/statistics", summary="Get organization-scoped knowledge statistics")
def knowledge_statistics(x_org_id: str = Header(default="default", alias="x-org-id")) -> dict[str, Any]:
    return get_knowledge_engine().statistics(organization_id=x_org_id)


@router.post("/documents/upload", summary="Upload and process a local document (PDF, DOCX, TXT, MD, JSON, CSV)")
async def upload_knowledge_document(
    file: UploadFile = File(...),
    strategy: ChunkStrategy = Form(default="structure"),
    chunk_size: int = Form(default=800),
    chunk_overlap: int = Form(default=120),
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
    x_user_role: str = Header(default="MEMBER", alias="x-user-role"),
) -> dict[str, Any]:
    if x_user_role.strip().upper() in {"GUEST", "VIEWER"}:
        raise HTTPException(status_code=403, detail="Read-only role cannot upload documents.")
    content = await file.read()
    try:
        doc = get_knowledge_engine().ingest_document(
            organization_id=x_org_id,
            owner_id=x_user_id,
            filename=file.filename or "untitled.txt",
            content=content,
            strategy=strategy,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
        )
        return doc.model_dump()
    except DocumentIngestionError as exc:
        raise HTTPException(status_code=400, detail={"code": exc.code, "message": exc.message}) from exc


@router.get("/documents", summary="List organization-scoped knowledge documents")
def list_knowledge_documents(x_org_id: str = Header(default="default", alias="x-org-id")) -> dict[str, Any]:
    docs = get_knowledge_engine().list_documents(organization_id=x_org_id)
    return {"count": len(docs), "documents": [d.model_dump() for d in docs]}


@router.get("/documents/{document_id}", summary="Get a single knowledge document")
def get_knowledge_document(
    document_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        doc = get_knowledge_engine().get_document(organization_id=x_org_id, document_id=document_id)
    except KnowledgeAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    return doc.model_dump()


@router.delete("/documents/{document_id}", summary="Delete document and remove Qdrant vectors")
def delete_knowledge_document(
    document_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_role: str = Header(default="MEMBER", alias="x-user-role"),
) -> dict[str, Any]:
    if x_user_role.strip().upper() in {"GUEST", "VIEWER"}:
        raise HTTPException(status_code=403, detail="Read-only role cannot delete documents.")
    try:
        deleted = get_knowledge_engine().delete_document(organization_id=x_org_id, document_id=document_id)
    except KnowledgeAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Document '{document_id}' not found.")
    return {"deleted": True, "document_id": document_id}


@router.post("/documents/{document_id}/reprocess", summary="Rechunk and reindex an existing document")
def reprocess_knowledge_document(
    document_id: str,
    strategy: ChunkStrategy = "structure",
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        doc = get_knowledge_engine().reprocess_document(
            organization_id=x_org_id,
            document_id=document_id,
            strategy=strategy,
        )
        return doc.model_dump()
    except KnowledgeAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/search", summary="Hybrid local search (Dense Qdrant when ready + BM25 + ML reranker)")
def search_knowledge(
    req: KnowledgeSearchRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    return get_knowledge_engine().search(
        query=req.query,
        organization_id=x_org_id,
        top_k=req.top_k,
        document_id=req.document_id,
    ).model_dump()


@router.post("/retrieve", summary="Retrieve source-grounded context and citations for agents")
def retrieve_knowledge(
    req: KnowledgeSearchRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    return get_knowledge_engine().retrieve_grounded(
        query=req.query,
        organization_id=x_org_id,
        top_k=req.top_k,
        document_id=req.document_id,
    ).model_dump()
