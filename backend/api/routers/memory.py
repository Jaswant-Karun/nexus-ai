from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from schemas.memory import (
    MemoryCreateRequest,
    MemoryItem,
    MemoryPolicy,
    MemorySearchRequest,
    MemoryUpdateRequest,
)
from services.memory_service import (
    clear_memories,
    delete_memory,
    get_policy,
    list_memories,
    search_memories,
    store_memory,
    update_memory,
    update_policy,
)

router = APIRouter()


@router.get("/policy", response_model=MemoryPolicy)
def get_memory_policy_endpoint(namespace: str = Query(default="local")) -> MemoryPolicy:
    return get_policy(namespace=namespace)


@router.put("/policy", response_model=MemoryPolicy)
def update_memory_policy_endpoint(payload: MemoryPolicy) -> MemoryPolicy:
    return update_policy(payload)


@router.post("", response_model=MemoryItem, status_code=201)
def create_memory_endpoint(payload: MemoryCreateRequest) -> MemoryItem:
    return store_memory(payload)


@router.get("", response_model=list[MemoryItem])
def list_memories_endpoint(
    namespace: str = Query(default="local"),
    scope: str | None = Query(default=None),
    project_id: str | None = Query(default=None),
    include_unapproved: bool = Query(default=True),
    limit: int = Query(default=100, ge=1, le=200),
) -> list[MemoryItem]:
    return list_memories(
        namespace=namespace,
        scope=scope,
        project_id=project_id,
        include_unapproved=include_unapproved,
        limit=limit,
    )


@router.post("/search", response_model=list[MemoryItem])
def search_memories_endpoint(payload: MemorySearchRequest) -> list[MemoryItem]:
    return search_memories(payload)


@router.patch("/{memory_id}", response_model=MemoryItem)
def update_memory_endpoint(
    memory_id: str,
    payload: MemoryUpdateRequest,
    namespace: str | None = Query(default=None),
) -> MemoryItem:
    updated = update_memory(memory_id=memory_id, payload=payload, namespace=namespace)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Memory '{memory_id}' not found.")
    return updated


@router.delete("/{memory_id}")
def delete_memory_endpoint(
    memory_id: str,
    namespace: str | None = Query(default=None),
) -> dict[str, object]:
    deleted = delete_memory(memory_id=memory_id, namespace=namespace)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Memory '{memory_id}' not found.")
    return {"deleted": True, "id": memory_id}


@router.delete("")
def clear_memories_endpoint(
    namespace: str = Query(default="local"),
    scope: str | None = Query(default=None),
) -> dict[str, object]:
    removed = clear_memories(namespace=namespace, scope=scope)
    return {"cleared": removed, "namespace": namespace}
