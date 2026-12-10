"""Schemas for Unified Qdrant Vector Search, Hybrid RAG, OCR, and Grounded QA."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class IndexRequest(BaseModel):
    collection: str
    documents: list[str]
    metadata: list[dict[str, Any]] = Field(default_factory=list)
    ids: list[str] = Field(default_factory=list)
    embed_model: str = "auto"


class IndexResponse(BaseModel):
    collection: str
    indexed: int
    failed: int
    ids: list[str]
    model_used: str = ""
    provider_used: str = ""
    dimensions: int = 0


class SearchRequest(BaseModel):
    collection: str
    query: str
    top_k: int = Field(default=5, ge=1, le=50)
    score_threshold: float = 0.0
    embed_model: str = "auto"
    filters: dict[str, Any] = Field(default_factory=dict)


class SearchHit(BaseModel):
    id: str
    score: float
    text: str
    metadata: dict[str, Any] = Field(default_factory=dict)


class SearchResponse(BaseModel):
    query: str
    collection: str
    hits: list[SearchHit]
    total: int
    model_used: str = ""
    provider_used: str = ""
    reranked: bool = False


class HybridSearchRequest(BaseModel):
    collection: str
    query: str
    top_k: int = Field(default=5, ge=1, le=50)
    bm25_weight: float = Field(default=0.35, ge=0.0, le=1.0)
    vector_weight: float = Field(default=0.65, ge=0.0, le=1.0)
    score_threshold: float = 0.0
    embed_model: str = "auto"
    filters: dict[str, Any] = Field(default_factory=dict)
    rerank: bool = False
    rerank_model: str | None = None


class DeleteRequest(BaseModel):
    collection: str
    ids: list[str] = Field(default_factory=list)
    filter_key: str | None = None
    filter_value: str | None = None


class RagPassage(BaseModel):
    id: str
    title: str
    text: str
    source_url: str | None = None
    chunk_index: int | None = None
    score: float = 0.0


class RagAnswerRequest(BaseModel):
    query: str = Field(min_length=2, max_length=2000)
    passages: list[RagPassage] = Field(default_factory=list)
    model: str = "auto"
    min_score: float = 0.15


class RagAnswerResponse(BaseModel):
    query: str
    answer: str
    grounded: bool
    citations_used: list[RagPassage] = Field(default_factory=list)
    model_used: str = ""
    provider_used: str = ""


class OcrExtractRequest(BaseModel):
    filename: str = "scan.png"
    mime_type: str = "image/png"
    content_base64: str = Field(min_length=4)
    model: str = "auto"


class OcrExtractResponse(BaseModel):
    text: str
    ocr_engine: str
    ocr_used: bool
    notes: str = ""
