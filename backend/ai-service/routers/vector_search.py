"""Router — Vector Search (Qdrant), Hybrid Rerank, OCR, and Grounded RAG Answer endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from providers.base import ProviderError
from schemas.vector_search import (
    DeleteRequest,
    HybridSearchRequest,
    IndexRequest,
    IndexResponse,
    OcrExtractRequest,
    OcrExtractResponse,
    RagAnswerRequest,
    RagAnswerResponse,
    SearchRequest,
    SearchResponse,
)
from vector_search.qdrant_store import (
    answer_with_citations,
    delete_documents,
    extract_ocr_text,
    hybrid_search,
    index_documents,
    search_documents,
)

router = APIRouter(prefix="/vector-search", tags=["Vector Search"])


@router.post("/index", response_model=IndexResponse, summary="Index documents into Qdrant via unified embeddings")
def index(request: IndexRequest) -> IndexResponse:
    try:
        return index_documents(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/search", response_model=SearchResponse, summary="Dense vector similarity search")
def search(request: SearchRequest) -> SearchResponse:
    try:
        return search_documents(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/hybrid-search", response_model=SearchResponse, summary="Hybrid BM25 + dense vector + optional rerank search")
def hybrid(request: HybridSearchRequest) -> SearchResponse:
    try:
        return hybrid_search(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/ocr", response_model=OcrExtractResponse, summary="Extract OCR text from scanned image/PDF bytes when configured")
def ocr_extract(request: OcrExtractRequest) -> OcrExtractResponse:
    try:
        return extract_ocr_text(request)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"OCR extraction failed: {exc}") from exc


@router.post("/rag-answer", response_model=RagAnswerResponse, summary="Synthesize citation-grounded answer from retrieved chunks")
def rag_answer(request: RagAnswerRequest) -> RagAnswerResponse:
    try:
        return answer_with_citations(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.delete("/delete", summary="Delete documents from Qdrant collection by IDs or metadata filter")
def delete(request: DeleteRequest) -> dict:
    try:
        return delete_documents(request)
    except ProviderError:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/delete", summary="Delete documents (POST compatibility) from Qdrant collection")
def delete_post(request: DeleteRequest) -> dict:
    return delete(request)
