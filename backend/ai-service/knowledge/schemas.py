"""Typed Pydantic v2 schemas for NEXUS Local RAG and Knowledge Engine."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field

FileType = Literal["pdf", "docx", "txt", "md", "json", "csv"]
ChunkStrategy = Literal["fixed", "overlap", "paragraph", "structure"]


class KnowledgeDocument(BaseModel):
    document_id: str = Field(default_factory=lambda: f"doc_{uuid.uuid4().hex[:12]}")
    organization_id: str
    owner_id: str
    filename: str
    file_type: FileType
    file_size: int
    checksum: str
    metadata: dict[str, Any] = Field(default_factory=dict)
    processing_status: Literal["pending", "processed", "failed"] = "pending"
    chunk_count: int = 0
    embedding_model: str = "EMBEDDING_MODEL_NOT_AVAILABLE"
    error: str | None = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class KnowledgeChunk(BaseModel):
    chunk_id: str = Field(default_factory=lambda: f"chk_{uuid.uuid4().hex[:12]}")
    document_id: str
    organization_id: str
    chunk_index: int
    content: str
    page_number: int | None = None
    section_heading: str | None = None
    source_metadata: dict[str, Any] = Field(default_factory=dict)
    content_checksum: str


class RetrievalHit(BaseModel):
    chunk_id: str
    document_id: str
    document_name: str
    content: str
    score: float
    retrieval_method: str
    page_number: int | None = None
    section_heading: str | None = None
    source_metadata: dict[str, Any] = Field(default_factory=dict)


class RetrievalResult(BaseModel):
    query: str
    organization_id: str
    hits: list[RetrievalHit] = Field(default_factory=list)
    methods_executed: list[str] = Field(default_factory=list)
    embedding_status: Literal["READY", "EMBEDDING_MODEL_NOT_AVAILABLE"] = "EMBEDDING_MODEL_NOT_AVAILABLE"
    lexical_fallback_used: bool = True
    limitation_note: str | None = None


class Citation(BaseModel):
    document_name: str
    document_id: str
    chunk_id: str
    page_number: int | None = None
    section_heading: str | None = None
    excerpt: str


class GroundedAnswer(BaseModel):
    query: str
    sufficient_evidence: bool
    answer: str = ""
    generation_model: str | None = None
    generation_used: bool = False
    supported_facts: list[str] = Field(default_factory=list)
    inferences: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    conflicting_evidence: list[str] = Field(default_factory=list)
    citations: list[Citation] = Field(default_factory=list)
    context_text: str = ""
    methods_executed: list[str] = Field(default_factory=list)
    lexical_fallback_used: bool = True
