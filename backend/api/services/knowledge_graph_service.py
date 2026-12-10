"""Persistent Knowledge Graph Service with SQLite durability, deduplication, provenance, traversal, and real DB stats."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import threading
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import HTTPException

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

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_graph.db"
_LOCK = threading.RLock()


def _db_path() -> Path:
    configured = os.getenv("GRAPH_SQLITE_PATH", "").strip()
    return Path(configured) if configured else _DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS kg_entities (
            id TEXT PRIMARY KEY,
            label TEXT NOT NULL,
            normalized_label TEXT NOT NULL,
            category TEXT NOT NULL,
            normalized_category TEXT NOT NULL,
            attributes_json TEXT NOT NULL DEFAULT '{}',
            source TEXT NOT NULL DEFAULT 'user',
            source_document_id TEXT,
            confidence REAL NOT NULL DEFAULT 0.8,
            organization_id TEXT NOT NULL DEFAULT 'default',
            project_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(organization_id, normalized_label, normalized_category)
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS kg_relationships (
            id TEXT PRIMARY KEY,
            subject_id TEXT NOT NULL REFERENCES kg_entities(id) ON DELETE CASCADE,
            predicate TEXT NOT NULL,
            normalized_predicate TEXT NOT NULL,
            object_id TEXT NOT NULL REFERENCES kg_entities(id) ON DELETE CASCADE,
            attributes_json TEXT NOT NULL DEFAULT '{}',
            source TEXT NOT NULL DEFAULT 'user',
            confidence REAL NOT NULL DEFAULT 0.8,
            organization_id TEXT NOT NULL DEFAULT 'default',
            project_id TEXT,
            created_at TEXT NOT NULL,
            UNIQUE(organization_id, subject_id, normalized_predicate, object_id)
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_kg_ent_org ON kg_entities (organization_id, category)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_kg_rel_org ON kg_relationships (organization_id, subject_id, object_id)")
    conn.commit()
    return conn


def _norm(val: str) -> str:
    return re.sub(r"\s+", " ", val.strip().lower())


def _parse_json(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        loaded = json.loads(str(raw or "{}"))
        return loaded if isinstance(loaded, dict) else {}
    except Exception:
        return {}


def _row_to_entity(row: sqlite3.Row, *, deduplicated: bool = False) -> Entity:
    return Entity(
        id=str(row["id"]),
        label=str(row["label"]),
        category=str(row["category"]),
        attributes=_parse_json(row["attributes_json"]),
        source=str(row["source"]),
        source_document_id=row["source_document_id"],
        confidence=float(row["confidence"]),
        organization_id=str(row["organization_id"]),
        project_id=row["project_id"],
        created_at=str(row["created_at"]),
        updated_at=str(row["updated_at"]),
        deduplicated=deduplicated,
    )


def _row_to_rel(row: sqlite3.Row) -> Relationship:
    return Relationship(
        id=str(row["id"]),
        subject_id=str(row["subject_id"]),
        predicate=str(row["predicate"]),
        object_id=str(row["object_id"]),
        attributes=_parse_json(row["attributes_json"]),
        source=str(row["source"]),
        confidence=float(row["confidence"]),
        organization_id=str(row["organization_id"]),
        project_id=row["project_id"],
        created_at=str(row["created_at"]),
    )


def create_entity(request: EntityCreateRequest) -> Entity:
    label = request.label.strip()
    category = request.category.strip()
    norm_lbl = _norm(label)
    norm_cat = _norm(category)
    now_iso = datetime.now(UTC).isoformat()

    with _LOCK, closing(_connect()) as conn:
        existing = conn.execute(
            "SELECT * FROM kg_entities WHERE organization_id = ? AND normalized_label = ? AND normalized_category = ?",
            (request.organization_id, norm_lbl, norm_cat),
        ).fetchone()
        if existing:
            merged_attrs = {**_parse_json(existing["attributes_json"]), **request.attributes}
            new_conf = max(float(existing["confidence"]), float(request.confidence))
            conn.execute(
                """
                UPDATE kg_entities
                SET attributes_json = ?, source = ?, source_document_id = COALESCE(?, source_document_id), confidence = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    json.dumps(merged_attrs),
                    request.source or existing["source"],
                    request.source_document_id,
                    new_conf,
                    now_iso,
                    existing["id"],
                ),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM kg_entities WHERE id = ?", (existing["id"],)).fetchone()
            assert updated is not None
            return _row_to_entity(updated, deduplicated=True)

        eid = f"ent_{uuid4().hex[:12]}"
        conn.execute(
            """
            INSERT INTO kg_entities
                (id, label, normalized_label, category, normalized_category, attributes_json, source, source_document_id, confidence, organization_id, project_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                eid,
                label,
                norm_lbl,
                category,
                norm_cat,
                json.dumps(request.attributes),
                request.source,
                request.source_document_id,
                request.confidence,
                request.organization_id,
                request.project_id,
                now_iso,
                now_iso,
            ),
        )
        conn.commit()
        created = conn.execute("SELECT * FROM kg_entities WHERE id = ?", (eid,)).fetchone()
        assert created is not None
        return _row_to_entity(created, deduplicated=False)


def update_entity(entity_id: str, request: EntityUpdateRequest, *, organization_id: str | None = None) -> Entity:
    now_iso = datetime.now(UTC).isoformat()
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute("SELECT * FROM kg_entities WHERE id = ?", (entity_id,)).fetchone()
        if not row or (organization_id and str(row["organization_id"]) != organization_id):
            raise HTTPException(status_code=404, detail="Entity not found")
        attrs = _parse_json(row["attributes_json"])
        if request.attributes is not None:
            attrs = {**attrs, **request.attributes}
        conn.execute(
            "UPDATE kg_entities SET attributes_json = ?, source = COALESCE(?, source), confidence = COALESCE(?, confidence), updated_at = ? WHERE id = ?",
            (json.dumps(attrs), request.source, request.confidence, now_iso, entity_id),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM kg_entities WHERE id = ?", (entity_id,)).fetchone()
        assert updated is not None
        return _row_to_entity(updated)


def delete_entity(entity_id: str, *, organization_id: str | None = None) -> bool:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute("SELECT organization_id FROM kg_entities WHERE id = ?", (entity_id,)).fetchone()
        if not row or (organization_id and str(row["organization_id"]) != organization_id):
            return False
        cur = conn.execute("DELETE FROM kg_entities WHERE id = ?", (entity_id,))
        conn.commit()
        return cur.rowcount > 0


def create_relationship(request: RelationshipCreateRequest) -> Relationship:
    now_iso = datetime.now(UTC).isoformat()
    norm_pred = _norm(request.predicate)

    with _LOCK, closing(_connect()) as conn:
        subj = conn.execute("SELECT organization_id FROM kg_entities WHERE id = ?", (request.subject_id,)).fetchone()
        obj = conn.execute("SELECT organization_id FROM kg_entities WHERE id = ?", (request.object_id,)).fetchone()
        if not subj or not obj:
            raise HTTPException(status_code=404, detail="Both relationship entities must exist")
        if str(subj["organization_id"]) != request.organization_id or str(obj["organization_id"]) != request.organization_id:
            raise HTTPException(status_code=403, detail="Relationship entities must belong to the same organization")

        existing = conn.execute(
            "SELECT * FROM kg_relationships WHERE organization_id = ? AND subject_id = ? AND normalized_predicate = ? AND object_id = ?",
            (request.organization_id, request.subject_id, norm_pred, request.object_id),
        ).fetchone()
        if existing:
            return _row_to_rel(existing)

        rid = f"rel_{uuid4().hex[:12]}"
        conn.execute(
            """
            INSERT INTO kg_relationships
                (id, subject_id, predicate, normalized_predicate, object_id, attributes_json, source, confidence, organization_id, project_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rid,
                request.subject_id,
                request.predicate.strip(),
                norm_pred,
                request.object_id,
                json.dumps(request.attributes),
                request.source,
                request.confidence,
                request.organization_id,
                request.project_id,
                now_iso,
            ),
        )
        conn.commit()
        created = conn.execute("SELECT * FROM kg_relationships WHERE id = ?", (rid,)).fetchone()
        assert created is not None
        return _row_to_rel(created)


def delete_relationship(rel_id: str, *, organization_id: str | None = None) -> bool:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute("SELECT organization_id FROM kg_relationships WHERE id = ?", (rel_id,)).fetchone()
        if not row or (organization_id and str(row["organization_id"]) != organization_id):
            return False
        cur = conn.execute("DELETE FROM kg_relationships WHERE id = ?", (rel_id,))
        conn.commit()
        return cur.rowcount > 0


def _degree_for(conn: sqlite3.Connection, entity_id: str) -> int:
    row = conn.execute(
        "SELECT COUNT(*) AS cnt FROM kg_relationships WHERE subject_id = ? OR object_id = ?",
        (entity_id, entity_id),
    ).fetchone()
    return int(row["cnt"] if row else 0)


def list_entities(organization_id: str = "default", category: str | None = None, limit: int = 50) -> list[GraphSearchResult]:
    with _LOCK, closing(_connect()) as conn:
        if category:
            rows = conn.execute(
                "SELECT * FROM kg_entities WHERE organization_id = ? AND normalized_category = ? ORDER BY updated_at DESC LIMIT ?",
                (organization_id, _norm(category), limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM kg_entities WHERE organization_id = ? ORDER BY updated_at DESC LIMIT ?",
                (organization_id, limit),
            ).fetchall()
        return [GraphSearchResult(entity=_row_to_entity(r), degree=_degree_for(conn, str(r["id"]))) for r in rows]


def search_entities(query: str, limit: int = 20, *, organization_id: str = "default") -> list[GraphSearchResult]:
    terms = set(re.findall(r"[a-z0-9]{2,}", query.lower()))
    if not terms:
        return []
    with _LOCK, closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT * FROM kg_entities WHERE organization_id = ?",
            (organization_id,),
        ).fetchall()
        results: list[GraphSearchResult] = []
        for r in rows:
            haystack = f"{r['label']} {r['category']} {r['attributes_json']}".lower()
            hay_terms = set(re.findall(r"[a-z0-9]{2,}", haystack))
            if (terms & hay_terms) or any(t in haystack for t in terms):
                results.append(GraphSearchResult(entity=_row_to_entity(r), degree=_degree_for(conn, str(r["id"]))))
    return sorted(results, key=lambda res: (res.degree, res.entity.confidence), reverse=True)[:limit]


def search_relationships(query: str = "", limit: int = 50, *, organization_id: str = "default") -> list[RelationshipDetail]:
    terms = set(re.findall(r"[a-z0-9]{2,}", query.lower())) if query.strip() else set()
    with _LOCK, closing(_connect()) as conn:
        rows = conn.execute(
            """
            SELECT r.*, s.label AS subj_label, o.label AS obj_label
            FROM kg_relationships r
            JOIN kg_entities s ON r.subject_id = s.id
            JOIN kg_entities o ON r.object_id = o.id
            WHERE r.organization_id = ?
            ORDER BY r.created_at DESC
            LIMIT ?
            """,
            (organization_id, limit * 2),
        ).fetchall()
    out: list[RelationshipDetail] = []
    for r in rows:
        if terms:
            hay = f"{r['subj_label']} {r['predicate']} {r['obj_label']} {r['source']}".lower()
            if not any(t in hay for t in terms):
                continue
        out.append(
            RelationshipDetail(
                relationship=_row_to_rel(r),
                subject_label=str(r["subj_label"]),
                object_label=str(r["obj_label"]),
            )
        )
    return out[:limit]


def neighbours(entity_id: str, *, organization_id: str | None = None, direction: str = "both") -> list[GraphNeighbour]:
    with _LOCK, closing(_connect()) as conn:
        root = conn.execute("SELECT * FROM kg_entities WHERE id = ?", (entity_id,)).fetchone()
        if not root or (organization_id and str(root["organization_id"]) != organization_id):
            raise HTTPException(status_code=404, detail="Entity not found")

        items: list[GraphNeighbour] = []
        if direction in {"both", "outgoing"}:
            out_rows = conn.execute(
                """
                SELECT r.*, e.id AS e_id, e.label, e.normalized_label, e.category, e.normalized_category,
                       e.attributes_json, e.source AS e_source, e.source_document_id, e.confidence AS e_conf,
                       e.organization_id AS e_org, e.project_id AS e_proj, e.created_at AS e_created, e.updated_at AS e_updated
                FROM kg_relationships r
                JOIN kg_entities e ON r.object_id = e.id
                WHERE r.subject_id = ?
                """,
                (entity_id,),
            ).fetchall()
            for r in out_rows:
                items.append(
                    GraphNeighbour(
                        relationship=_row_to_rel(r),
                        entity=Entity(
                            id=str(r["e_id"]),
                            label=str(r["label"]),
                            category=str(r["category"]),
                            attributes=_parse_json(r["attributes_json"]),
                            source=str(r["e_source"]),
                            source_document_id=r["source_document_id"],
                            confidence=float(r["e_conf"]),
                            organization_id=str(r["e_org"]),
                            project_id=r["e_proj"],
                            created_at=str(r["e_created"]),
                            updated_at=str(r["e_updated"]),
                        ),
                        direction="outgoing",
                    )
                )

        if direction in {"both", "incoming"}:
            in_rows = conn.execute(
                """
                SELECT r.*, e.id AS e_id, e.label, e.normalized_label, e.category, e.normalized_category,
                       e.attributes_json, e.source AS e_source, e.source_document_id, e.confidence AS e_conf,
                       e.organization_id AS e_org, e.project_id AS e_proj, e.created_at AS e_created, e.updated_at AS e_updated
                FROM kg_relationships r
                JOIN kg_entities e ON r.subject_id = e.id
                WHERE r.object_id = ?
                """,
                (entity_id,),
            ).fetchall()
            for r in in_rows:
                items.append(
                    GraphNeighbour(
                        relationship=_row_to_rel(r),
                        entity=Entity(
                            id=str(r["e_id"]),
                            label=str(r["label"]),
                            category=str(r["category"]),
                            attributes=_parse_json(r["attributes_json"]),
                            source=str(r["e_source"]),
                            source_document_id=r["source_document_id"],
                            confidence=float(r["e_conf"]),
                            organization_id=str(r["e_org"]),
                            project_id=r["e_proj"],
                            created_at=str(r["e_created"]),
                            updated_at=str(r["e_updated"]),
                        ),
                        direction="incoming",
                    )
                )
        return items


def get_graph_stats(organization_id: str = "default") -> GraphStatsResponse:
    with _LOCK, closing(_connect()) as conn:
        ent_cnt = int(
            conn.execute("SELECT COUNT(*) FROM kg_entities WHERE organization_id = ?", (organization_id,)).fetchone()[0]
        )
        rel_cnt = int(
            conn.execute("SELECT COUNT(*) FROM kg_relationships WHERE organization_id = ?", (organization_id,)).fetchone()[0]
        )
        cat_rows = conn.execute(
            "SELECT category, COUNT(*) AS cnt FROM kg_entities WHERE organization_id = ? GROUP BY category",
            (organization_id,),
        ).fetchall()
    avg_degree = round((2 * rel_cnt) / ent_cnt, 2) if ent_cnt > 0 else 0.0
    categories = {str(r["category"]): int(r["cnt"]) for r in cat_rows}
    return GraphStatsResponse(
        organization_id=organization_id,
        entity_count=ent_cnt,
        relationship_count=rel_cnt,
        avg_degree=avg_degree,
        categories=categories,
        store="sqlite",
    )
