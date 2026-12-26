"""Typed Pydantic v2 schemas for NEXUS Local Memory Engine & Knowledge Graph."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field

MemoryScope = Literal["working", "conversation", "project", "workflow", "agent", "long_term"]
VerificationStatus = Literal["user_verified", "system_confirmed", "unverified_assumption"]

ENTITY_TYPES = {"User", "Project", "Document", "Concept", "Agent", "Task", "Workflow", "Decision", "Technology"}
RELATION_TYPES = {
    "BELONGS_TO",
    "REFERENCES",
    "DEPENDS_ON",
    "CREATED_BY",
    "EXECUTED_BY",
    "RELATED_TO",
    "DERIVED_FROM",
    "VALIDATED_BY",
}


class MemoryRecord(BaseModel):
    memory_id: str = Field(default_factory=lambda: f"mem_{uuid.uuid4().hex[:12]}")
    organization_id: str
    user_id: str
    project_id: str | None = None
    conversation_id: str | None = None
    workflow_id: str | None = None
    agent_id: str | None = None
    memory_type: MemoryScope = "long_term"
    key: str | None = None
    content: str = Field(min_length=1, max_length=20_000)
    source_type: str = "user"
    source_reference: str = ""
    confidence: float = Field(default=0.85, ge=0.0, le=1.0)
    importance: int = Field(default=5, ge=1, le=10)
    verification_status: VerificationStatus = "user_verified"
    retention_policy: str = "standard"
    enabled: bool = True
    vector_id: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    last_accessed_at: str | None = None
    expiration_at: str | None = None


class MemoryPolicyConfig(BaseModel):
    user_id: str
    organization_id: str
    memory_enabled: bool = True
    working_ttl_hours: int = 4
    short_term_ttl_hours: int = 24
    long_term_retention_days: int = 90
    project_retention_days: int = 180


class MemorySearchHit(BaseModel):
    memory: MemoryRecord
    score: float
    retrieval_method: str
    reason: str


class MemorySearchResult(BaseModel):
    query: str
    organization_id: str
    hits: list[MemorySearchHit] = Field(default_factory=list)
    methods_executed: list[str] = Field(default_factory=list)
    lexical_fallback_used: bool = True


class GraphEntity(BaseModel):
    entity_id: str = Field(default_factory=lambda: f"ent_{uuid.uuid4().hex[:12]}")
    organization_id: str
    label: str = Field(min_length=1, max_length=200)
    entity_type: str = "Concept"
    source: str = "user"
    attributes: dict[str, Any] = Field(default_factory=dict)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class GraphRelationship(BaseModel):
    relationship_id: str = Field(default_factory=lambda: f"rel_{uuid.uuid4().hex[:12]}")
    organization_id: str
    source_id: str
    target_id: str
    relation_type: str
    source: str = "user"
    confidence: float = Field(default=0.9, ge=0.0, le=1.0)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
