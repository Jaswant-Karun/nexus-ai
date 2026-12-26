"""Local Organization-Isolated Knowledge Graph with Bounded Traversal."""

from __future__ import annotations

import threading
from collections import deque
from typing import Any

from memory.schemas import ENTITY_TYPES, RELATION_TYPES, GraphEntity, GraphRelationship


class GraphAccessError(PermissionError):
    pass


class LocalKnowledgeGraph:
    """Bounded, source-tracked knowledge graph supporting PostgreSQL sync and offline operation."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._entities: dict[str, GraphEntity] = {}
        self._relationships: dict[str, GraphRelationship] = {}

    def create_or_merge_entity(
        self,
        *,
        organization_id: str,
        label: str,
        entity_type: str = "Concept",
        source: str = "user",
        attributes: dict[str, Any] | None = None,
    ) -> GraphEntity:
        clean_type = entity_type if entity_type in ENTITY_TYPES else "Concept"
        clean_label = " ".join(label.strip().split())
        with self._lock:
            for existing in self._entities.values():
                if (
                    existing.organization_id == organization_id
                    and existing.entity_type == clean_type
                    and existing.label.lower() == clean_label.lower()
                ):
                    if attributes:
                        existing.attributes.update(attributes)
                    return existing
            ent = GraphEntity(
                organization_id=organization_id,
                label=clean_label,
                entity_type=clean_type,
                source=source,
                attributes=attributes or {},
            )
            self._entities[ent.entity_id] = ent
            return ent

    def create_relationship(
        self,
        *,
        organization_id: str,
        source_id: str,
        target_id: str,
        relation_type: str,
        source: str = "user",
        confidence: float = 0.9,
    ) -> GraphRelationship:
        if relation_type not in RELATION_TYPES:
            raise ValueError(f"Unsupported relation_type '{relation_type}'. Allowed: {sorted(RELATION_TYPES)}")
        with self._lock:
            src = self._entities.get(source_id)
            dst = self._entities.get(target_id)
            if not src or not dst:
                raise KeyError("Source or target entity not found.")
            if src.organization_id != organization_id or dst.organization_id != organization_id:
                raise GraphAccessError("Organization isolation violation on knowledge graph relationship.")

            for rel in self._relationships.values():
                if (
                    rel.organization_id == organization_id
                    and rel.source_id == source_id
                    and rel.target_id == target_id
                    and rel.relation_type == relation_type
                ):
                    return rel

            rel = GraphRelationship(
                organization_id=organization_id,
                source_id=source_id,
                target_id=target_id,
                relation_type=relation_type,
                source=source,
                confidence=confidence,
            )
            self._relationships[rel.relationship_id] = rel
            return rel

    def traverse(
        self,
        *,
        organization_id: str,
        entity_id: str,
        max_depth: int = 2,
        max_nodes: int = 50,
    ) -> dict[str, Any]:
        max_depth = max(1, min(max_depth, 4))
        with self._lock:
            root = self._entities.get(entity_id)
            if root is None:
                raise KeyError(f"Entity '{entity_id}' not found.")
            if root.organization_id != organization_id:
                raise GraphAccessError("Organization isolation violation on knowledge graph traversal.")

            visited: set[str] = {entity_id}
            seen_edges: set[str] = set()
            q: deque[tuple[str, int]] = deque([(entity_id, 0)])
            nodes: list[dict[str, Any]] = [root.model_dump()]
            edges: list[dict[str, Any]] = []

            while q and len(nodes) < max_nodes:
                cur_id, depth = q.popleft()
                if depth >= max_depth:
                    continue
                for rel in self._relationships.values():
                    if rel.organization_id != organization_id:
                        continue
                    nxt_id: str | None = None
                    if rel.source_id == cur_id:
                        nxt_id = rel.target_id
                    elif rel.target_id == cur_id:
                        nxt_id = rel.source_id
                    if nxt_id is None:
                        continue
                    if rel.relationship_id not in seen_edges:
                        seen_edges.add(rel.relationship_id)
                        edges.append(rel.model_dump())
                    if nxt_id not in visited and nxt_id in self._entities:
                        visited.add(nxt_id)
                        nodes.append(self._entities[nxt_id].model_dump())
                        q.append((nxt_id, depth + 1))

            return {"root_id": entity_id, "nodes": nodes, "edges": edges, "max_depth": max_depth}

    def delete_entity(self, *, organization_id: str, entity_id: str) -> bool:
        with self._lock:
            ent = self._entities.get(entity_id)
            if ent is None:
                return False
            if ent.organization_id != organization_id:
                raise GraphAccessError("Organization isolation violation on entity deletion.")
            self._entities.pop(entity_id, None)
            to_del = [
                rid for rid, r in self._relationships.items()
                if r.source_id == entity_id or r.target_id == entity_id
            ]
            for rid in to_del:
                self._relationships.pop(rid, None)
            return True

    def stats(self, *, organization_id: str) -> dict[str, Any]:
        with self._lock:
            ents = [e for e in self._entities.values() if e.organization_id == organization_id]
            rels = [r for r in self._relationships.values() if r.organization_id == organization_id]
            return {"entities_count": len(ents), "relationships_count": len(rels)}
