from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class EntityCreateRequest(BaseModel):
    label: str = Field(min_length=1, max_length=255)
    category: str = Field(min_length=1, max_length=80)
    attributes: dict[str, Any] = Field(default_factory=dict)
    source: str = Field(default="user", max_length=255)
    source_document_id: str | None = None
    confidence: float = Field(default=0.8, ge=0, le=1)
    organization_id: str = "default"
    project_id: str | None = None


class EntityUpdateRequest(BaseModel):
    attributes: dict[str, Any] | None = None
    source: str | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)


class Entity(BaseModel):
    id: str
    label: str
    category: str
    attributes: dict[str, Any] = Field(default_factory=dict)
    source: str
    source_document_id: str | None = None
    confidence: float
    organization_id: str = "default"
    project_id: str | None = None
    created_at: str = ""
    updated_at: str = ""
    deduplicated: bool = False


class RelationshipCreateRequest(BaseModel):
    subject_id: str
    predicate: str = Field(min_length=1, max_length=120)
    object_id: str
    attributes: dict[str, Any] = Field(default_factory=dict)
    source: str = Field(default="user", max_length=255)
    confidence: float = Field(default=0.8, ge=0, le=1)
    organization_id: str = "default"
    project_id: str | None = None


class Relationship(BaseModel):
    id: str
    subject_id: str
    predicate: str
    object_id: str
    attributes: dict[str, Any] = Field(default_factory=dict)
    source: str
    confidence: float
    organization_id: str = "default"
    project_id: str | None = None
    created_at: str = ""


class RelationshipDetail(BaseModel):
    relationship: Relationship
    subject_label: str
    object_label: str


class GraphSearchResult(BaseModel):
    entity: Entity
    degree: int


class GraphNeighbour(BaseModel):
    relationship: Relationship
    entity: Entity
    direction: str = "outgoing"


class GraphStatsResponse(BaseModel):
    organization_id: str
    entity_count: int
    relationship_count: int
    avg_degree: float
    categories: dict[str, int] = Field(default_factory=dict)
    store: str = "sqlite+qdrant"
