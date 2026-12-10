from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request

from schemas.knowledge_graph import (
    Entity,
    EntityCreateRequest,
    EntityUpdateRequest,
    GraphNeighbour,
    GraphSearchResult,
    GraphStatsResponse,
    Relationship,
    RelationshipCreateRequest,
    RelationshipDetail,
)
from services.knowledge_graph_service import (
    create_entity,
    create_relationship,
    delete_entity,
    delete_relationship,
    get_graph_stats,
    list_entities,
    neighbours,
    search_entities,
    search_relationships,
    update_entity,
)

router = APIRouter(prefix="/knowledge", tags=["knowledge-graph"])


def _resolve_org(request: Request, explicit_org: str | None = None) -> str:
    header_org = request.headers.get("x-org-id", "").strip()
    return explicit_org or header_org or "default"


@router.get("/stats", response_model=GraphStatsResponse)
def graph_stats(request: Request, organization_id: str | None = None) -> GraphStatsResponse:
    return get_graph_stats(_resolve_org(request, organization_id))


@router.get("/entities", response_model=list[GraphSearchResult])
def get_entities(
    request: Request,
    category: str | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    organization_id: str | None = None,
) -> list[GraphSearchResult]:
    return list_entities(_resolve_org(request, organization_id), category=category, limit=limit)


@router.post("/entities", response_model=Entity)
def add_entity(payload: EntityCreateRequest, request: Request) -> Entity:
    org = _resolve_org(request, payload.organization_id if payload.organization_id != "default" else None)
    return create_entity(payload.model_copy(update={"organization_id": org}))


@router.patch("/entities/{entity_id}", response_model=Entity)
def patch_entity(entity_id: str, payload: EntityUpdateRequest, request: Request) -> Entity:
    return update_entity(entity_id, payload, organization_id=_resolve_org(request))


@router.delete("/entities/{entity_id}")
def remove_entity(entity_id: str, request: Request) -> dict[str, object]:
    if not delete_entity(entity_id, organization_id=_resolve_org(request)):
        raise HTTPException(status_code=404, detail="Entity not found")
    return {"deleted": True, "id": entity_id}


@router.get("/relationships", response_model=list[RelationshipDetail])
def get_relationships(
    request: Request,
    q: str = "",
    limit: int = Query(default=50, ge=1, le=200),
    organization_id: str | None = None,
) -> list[RelationshipDetail]:
    return search_relationships(q, limit=limit, organization_id=_resolve_org(request, organization_id))


@router.post("/relationships", response_model=Relationship)
def add_relationship(payload: RelationshipCreateRequest, request: Request) -> Relationship:
    org = _resolve_org(request, payload.organization_id if payload.organization_id != "default" else None)
    return create_relationship(payload.model_copy(update={"organization_id": org}))


@router.delete("/relationships/{rel_id}")
def remove_relationship(rel_id: str, request: Request) -> dict[str, object]:
    if not delete_relationship(rel_id, organization_id=_resolve_org(request)):
        raise HTTPException(status_code=404, detail="Relationship not found")
    return {"deleted": True, "id": rel_id}


@router.get("/search", response_model=list[GraphSearchResult])
def search_graph(
    request: Request,
    query: str = Query(min_length=2),
    limit: int = Query(default=20, ge=1, le=100),
    organization_id: str | None = None,
) -> list[GraphSearchResult]:
    return search_entities(query, limit, organization_id=_resolve_org(request, organization_id))


@router.get("/entities/{entity_id}/neighbors", response_model=list[GraphNeighbour])
def get_neighbours(
    entity_id: str,
    request: Request,
    direction: str = Query(default="both"),
) -> list[GraphNeighbour]:
    return neighbours(entity_id, organization_id=_resolve_org(request), direction=direction)
