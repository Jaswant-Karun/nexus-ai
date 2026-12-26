"""Router — NEXUS Local Memory Engine, Knowledge Graph, and Dependency Status (/api/v1/memory)."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Header, HTTPException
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

from agents.communication.message_types import MessageType  # noqa: E402
from memory.engine import get_memory_engine  # noqa: E402
from memory.graph import GraphAccessError  # noqa: E402
from memory.schemas import MemoryPolicyConfig, MemoryScope  # noqa: E402
from memory.store import MemoryAccessError  # noqa: E402

router = APIRouter(prefix="/memory", tags=["Memory"])


class CreateMemoryRequest(BaseModel):
    content: str = Field(min_length=1, max_length=20_000)
    memory_type: MemoryScope = "long_term"
    project_id: str | None = None
    conversation_id: str | None = None
    workflow_id: str | None = None
    agent_id: str | None = None
    source_type: str = "user"
    source_reference: str = ""
    importance: int = Field(default=5, ge=1, le=10)
    ttl_hours: int | None = Field(default=None, ge=1, le=8760)
    metadata: dict[str, Any] = Field(default_factory=dict)


class UpdateMemoryRequest(BaseModel):
    content: str | None = Field(default=None, min_length=1, max_length=20_000)
    importance: int | None = Field(default=None, ge=1, le=10)
    enabled: bool | None = None


class SearchMemoryRequest(BaseModel):
    query: str = Field(min_length=1, max_length=2000)
    memory_type: MemoryScope | None = None
    project_id: str | None = None
    top_k: int = Field(default=5, ge=1, le=25)


class GraphEntityRequest(BaseModel):
    label: str = Field(min_length=1, max_length=200)
    entity_type: str = "Concept"
    source: str = "user"
    attributes: dict[str, Any] = Field(default_factory=dict)


class GraphRelRequest(BaseModel):
    source_id: str
    target_id: str
    relation_type: str
    source: str = "user"


@router.get("/health", summary="Check Local Memory, PostgreSQL, and Qdrant health")
def memory_health() -> dict[str, Any]:
    return get_memory_engine().health()


@router.get("/statistics", summary="Get user/organization-scoped memory and graph statistics")
def memory_statistics(
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    eng = get_memory_engine()
    items = eng.store.list_memories(organization_id=x_org_id, user_id=x_user_id)
    by_scope: dict[str, int] = {}
    for m in items:
        by_scope[m.memory_type] = by_scope.get(m.memory_type, 0) + 1
    return {
        "organization_id": x_org_id,
        "total_memories": len(items),
        "by_scope": by_scope,
        "graph": eng.graph.stats(organization_id=x_org_id),
    }


@router.get("/dependencies", summary="Inspect local capabilities vs optional external integrations")
def dependency_status() -> dict[str, Any]:
    eng = get_memory_engine()
    h = eng.health()
    return {
        "offline_core_ready": True,
        "external_ai_apis": "removed",
        "local_capabilities": {
            "postgres": h["postgres_connected"],
            "qdrant": h["qdrant"].get("reachable", False),
            "lexical_rag_and_memory": True,
            "specialized_ml_models": 7,
            "internal_agent_bus": True,
            "awse_planner": True,
        },
        "optional_external_integrations": {
            "smtp_email": bool((os.getenv("SMTP_HOST") or "").strip()),
            "resend_email": bool((os.getenv("RESEND_API_KEY") or "").strip()),
            "live_web_search": "unavailable_offline",
        },
    }


@router.get("/export", summary="Export user-owned memory records")
def export_memories(
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    return get_memory_engine().store.export_user_memories(organization_id=x_org_id, user_id=x_user_id)


@router.post("/create", summary="Create a persistent memory record")
def create_memory(
    req: CreateMemoryRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    eng = get_memory_engine()
    try:
        rec, warnings = eng.store.create(
            organization_id=x_org_id,
            user_id=x_user_id,
            content=req.content,
            memory_type=req.memory_type,
            project_id=req.project_id,
            conversation_id=req.conversation_id,
            workflow_id=req.workflow_id,
            agent_id=req.agent_id,
            source_type=req.source_type,
            source_reference=req.source_reference,
            importance=req.importance,
            ttl_hours=req.ttl_hours,
            metadata=req.metadata,
        )
        eng.emit_memory_event(event_type=MessageType.MEMORY_UPDATED, memory_id=rec.memory_id, organization_id=x_org_id)
        return {"memory": rec.model_dump(), "warnings": warnings}
    except MemoryAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.get("", summary="List user-owned memories")
def list_memories(
    memory_type: MemoryScope | None = None,
    project_id: str | None = None,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    items = get_memory_engine().store.list_memories(
        organization_id=x_org_id,
        user_id=x_user_id,
        memory_type=memory_type,
        project_id=project_id,
    )
    return {"count": len(items), "memories": [m.model_dump() for m in items]}


@router.post("/search", summary="Search user/org-isolated memories")
def search_memories(
    req: SearchMemoryRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    return get_memory_engine().store.search(
        query=req.query,
        organization_id=x_org_id,
        user_id=x_user_id,
        memory_type=req.memory_type,
        project_id=req.project_id,
        top_k=req.top_k,
    ).model_dump()


@router.post("/consolidate", summary="Deduplicate and purge expired memories")
def consolidate_memories(
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    return get_memory_engine().store.consolidate(organization_id=x_org_id, user_id=x_user_id)


@router.post("/policy", summary="Update user memory retention and collection policy")
def update_memory_policy(
    policy: MemoryPolicyConfig,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    if policy.organization_id != x_org_id or policy.user_id != x_user_id:
        raise HTTPException(status_code=403, detail="Cannot modify another user's memory policy.")
    return get_memory_engine().store.update_policy(policy).model_dump()


@router.post("/graph/entities", summary="Create or merge an organization-scoped knowledge graph entity")
def create_graph_entity(
    req: GraphEntityRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    ent = get_memory_engine().graph.create_or_merge_entity(
        organization_id=x_org_id,
        label=req.label,
        entity_type=req.entity_type,
        source=req.source,
        attributes=req.attributes,
    )
    return ent.model_dump()


@router.post("/graph/relationships", summary="Create a source-tracked knowledge graph relationship")
def create_graph_relationship(
    req: GraphRelRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        rel = get_memory_engine().graph.create_relationship(
            organization_id=x_org_id,
            source_id=req.source_id,
            target_id=req.target_id,
            relation_type=req.relation_type,
            source=req.source,
        )
        return rel.model_dump()
    except GraphAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/graph/traverse/{entity_id}", summary="Bounded traversal from a knowledge graph entity")
def traverse_graph(
    entity_id: str,
    max_depth: int = 2,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        return get_memory_engine().graph.traverse(
            organization_id=x_org_id,
            entity_id=entity_id,
            max_depth=max_depth,
        )
    except GraphAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/{memory_id}", summary="Get a single memory record")
def get_memory(
    memory_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    try:
        rec = get_memory_engine().store.get(memory_id=memory_id, organization_id=x_org_id, user_id=x_user_id)
    except MemoryAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not rec:
        raise HTTPException(status_code=404, detail=f"Memory '{memory_id}' not found.")
    return rec.model_dump()


@router.patch("/{memory_id}", summary="Update or correct a memory record")
def patch_memory(
    memory_id: str,
    req: UpdateMemoryRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    try:
        rec = get_memory_engine().store.update(
            memory_id=memory_id,
            organization_id=x_org_id,
            user_id=x_user_id,
            content=req.content,
            importance=req.importance,
            enabled=req.enabled,
        )
    except MemoryAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not rec:
        raise HTTPException(status_code=404, detail=f"Memory '{memory_id}' not found.")
    return rec.model_dump()


@router.delete("/{memory_id}", summary="Delete a memory record and its Qdrant vector")
def delete_memory(
    memory_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
) -> dict[str, Any]:
    eng = get_memory_engine()
    try:
        deleted = eng.store.delete(memory_id=memory_id, organization_id=x_org_id, user_id=x_user_id)
    except MemoryAccessError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Memory '{memory_id}' not found.")
    eng.emit_memory_event(event_type=MessageType.MEMORY_DELETED, memory_id=memory_id, organization_id=x_org_id)
    return {"deleted": True, "memory_id": memory_id}
