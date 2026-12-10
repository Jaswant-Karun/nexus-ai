from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class DocumentIngestRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=1, max_length=2_000_000)
    mime_type: str = "text/plain"
    source: str | None = None
    organization_id: str = "default"


class DocumentChunk(BaseModel):
    document_id: str
    chunk_id: str
    vector_id: str = ""
    text: str
    chunk_index: int
    source: str
    organization_id: str = "default"


class DocumentIngestResponse(BaseModel):
    document_id: str
    name: str
    chunk_count: int
    characters: int
    status: str
    vector_backend: str = "persistent_bm25"
    ocr_used: bool = False
    metadata: dict[str, Any] = Field(default_factory=dict)


class DocumentSummary(BaseModel):
    document_id: str
    name: str
    mime_type: str
    source: str
    organization_id: str
    chunk_count: int
    size_bytes: int
    status: str
    ocr_used: bool = False
    vector_backend: str = "persistent_bm25"
    error_message: str | None = None
    created_at: str


class RetrievalRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    limit: int = Field(default=5, ge=1, le=20)
    organization_id: str = "default"
    mode: str = "hybrid"
    min_score: float = 0.14
    rerank: bool = False


class RetrievalResult(BaseModel):
    chunk_id: str
    document_id: str
    text: str
    source: str
    relevance: float
    chunk_index: int = 0
    semantic_score: float = 0.0
    lexical_score: float = 0.0
    rerank_score: float | None = None


class RagQaRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1500)
    limit: int = Field(default=5, ge=1, le=15)
    organization_id: str = "default"
    mode: str = "hybrid"
    min_score: float = 0.18
    rerank: bool = True
    model: str = "auto"


class RagQaResponse(BaseModel):
    query: str
    answer: str
    grounded: bool
    citations: list[RetrievalResult] = Field(default_factory=list)
    model_used: str = ""
    provider_used: str = ""
    retrieval_mode: str = "hybrid"
    reranked: bool = False
