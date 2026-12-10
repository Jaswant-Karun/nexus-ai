from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

MemoryScope = Literal["session", "conversation", "project", "long_term", "working", "agent"]


class MemoryCreateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=10_000)
    scope: MemoryScope = "conversation"
    namespace: str = Field(default="local", min_length=1, max_length=120)
    importance: int = Field(default=50, ge=0, le=100)
    project_id: str | None = None
    approved: bool = True
    enabled: bool = True
    ttl_hours: int | None = Field(default=None, ge=1, le=8760)
    metadata: dict[str, Any] = Field(default_factory=dict)


class MemoryUpdateRequest(BaseModel):
    content: str | None = Field(default=None, min_length=1, max_length=10_000)
    importance: int | None = Field(default=None, ge=0, le=100)
    approved: bool | None = None
    enabled: bool | None = None


class MemoryItem(BaseModel):
    id: str
    content: str
    scope: MemoryScope
    namespace: str
    importance: int
    project_id: str | None = None
    approved: bool = True
    enabled: bool = True
    expires_at: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str


class MemorySearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    namespace: str = Field(default="local", min_length=1, max_length=120)
    scope: MemoryScope | None = None
    project_id: str | None = None
    limit: int = Field(default=10, ge=1, le=50)
    include_unapproved: bool = False


class MemoryPolicy(BaseModel):
    namespace: str = "local"
    memory_enabled: bool = True
    auto_approve_long_term: bool = False
    short_term_ttl_hours: int = 24
    working_ttl_hours: int = 4
    long_term_retention_days: int = 90
    agent_retention_days: int = 30
    project_retention_days: int = 180
