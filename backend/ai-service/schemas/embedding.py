"""Schemas for Unified Embedding module."""

from __future__ import annotations

from pydantic import BaseModel, Field


class EmbedRequest(BaseModel):
    texts: list[str] = Field(min_length=1)
    model: str = "auto"
    provider: str | None = None
    normalize: bool = True


class EmbedResponse(BaseModel):
    model: str
    provider: str = ""
    embeddings: list[list[float]]
    dimensions: int
    token_count: int


class SimilarityRequest(BaseModel):
    text_a: str
    text_b: str
    model: str = "auto"
    provider: str | None = None


class SimilarityResponse(BaseModel):
    text_a: str
    text_b: str
    score: float  # cosine similarity 0-1
    model: str
    provider: str = ""


class BatchEmbedRequest(BaseModel):
    texts: list[str]
    model: str = "auto"
    provider: str | None = None
    batch_size: int = 64
