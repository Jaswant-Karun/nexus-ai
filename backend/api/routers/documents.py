from __future__ import annotations

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from schemas.documents import (
    DocumentIngestRequest,
    DocumentIngestResponse,
    DocumentSummary,
    RagQaRequest,
    RagQaResponse,
    RetrievalRequest,
    RetrievalResult,
)
from services.rag_service import (
    answer_rag_question,
    delete_document,
    ingest_document,
    ingest_uploaded_file,
    list_documents,
    search_documents,
)

router = APIRouter(tags=["documents"])


@router.get("/documents", response_model=list[DocumentSummary])
def get_documents(organization_id: str | None = None, limit: int = 50) -> list[DocumentSummary]:
    return list_documents(organization_id=organization_id, limit=limit)


@router.post("/documents/ingest", response_model=DocumentIngestResponse)
def create_document(request: DocumentIngestRequest) -> DocumentIngestResponse:
    return ingest_document(request)


@router.post("/documents/upload", response_model=DocumentIngestResponse)
async def upload_document(
    file: UploadFile = File(...),
    organization_id: str = Form("default"),
) -> DocumentIngestResponse:
    raw = await file.read()
    try:
        return ingest_uploaded_file(
            file.filename or "upload.txt",
            file.content_type or "application/octet-stream",
            raw,
            organization_id=organization_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/documents/{document_id}")
def remove_document(document_id: str, organization_id: str | None = None) -> dict[str, object]:
    deleted = delete_document(document_id, organization_id=organization_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Document not found.")
    return {"success": True, "deleted": document_id}


@router.post("/rag/search", response_model=list[RetrievalResult])
def search_knowledge(request: RetrievalRequest) -> list[RetrievalResult]:
    return search_documents(
        request.query,
        limit=request.limit,
        organization_id=request.organization_id,
        mode=request.mode,
        min_score=request.min_score,
        rerank=request.rerank,
    )


@router.post("/rag/qa", response_model=RagQaResponse)
def rag_question_answer(request: RagQaRequest) -> RagQaResponse:
    return answer_rag_question(request)
