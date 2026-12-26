"""PostgreSQL-backed + Qdrant-indexed Local Memory Store with BM25 lexical fallback."""

from __future__ import annotations

import json
import math
import os
import re
import threading
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any

from knowledge.embedder import EmbeddingError, LocalEmbeddingEngine
from knowledge.qdrant_index import QdrantIndexManager
from knowledge.schemas import KnowledgeChunk
from memory.extractor import (
    compute_confidence,
    detect_contradiction,
    normalize_memory_key,
    redact_sensitive_text,
)
from memory.schemas import (
    MemoryPolicyConfig,
    MemoryRecord,
    MemoryScope,
    MemorySearchHit,
    MemorySearchResult,
)

_WORD_RE = re.compile(r"[a-z0-9_]{2,}")


class MemoryAccessError(PermissionError):
    pass


class LocalMemoryStore:
    """Manages layered memory persistence across PostgreSQL, Qdrant, and in-process cache."""

    def __init__(
        self,
        *,
        embedder: LocalEmbeddingEngine | None = None,
        qdrant: QdrantIndexManager | None = None,
        enable_postgres: bool = True,
    ) -> None:
        self.embedder = embedder or LocalEmbeddingEngine()
        self.qdrant = qdrant or QdrantIndexManager(collection="nexus_memory", vector_dim=self.embedder.expected_dim)
        self._enable_postgres = enable_postgres
        self._lock = threading.RLock()
        self._records: dict[str, MemoryRecord] = {}
        self._policies: dict[str, MemoryPolicyConfig] = {}

    def _pg_connect(self):
        if not self._enable_postgres:
            return None
        db_url = (os.getenv("DATABASE_URL") or "").strip()
        if not db_url:
            return None
        try:
            import psycopg2  # type: ignore[import-untyped]
            return psycopg2.connect(db_url, connect_timeout=2)
        except Exception:
            return None

    def _pg_upsert(self, rec: MemoryRecord) -> bool:
        conn = self._pg_connect()
        if conn is None:
            return False
        try:
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO "ConversationMemory"
                          ("id", "userId", "organizationId", "conversationId", "projectId", "scope", "key", "content", "importance", "approved", "enabled", "vectorId", "metadata", "expiresAt", "createdAt", "updatedAt")
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, NOW(), NOW())
                        ON CONFLICT ("id") DO UPDATE SET
                          "content" = EXCLUDED."content",
                          "importance" = EXCLUDED."importance",
                          "enabled" = EXCLUDED."enabled",
                          "vectorId" = EXCLUDED."vectorId",
                          "metadata" = EXCLUDED."metadata",
                          "updatedAt" = NOW()
                        """,
                        (
                            rec.memory_id,
                            rec.user_id,
                            rec.organization_id,
                            rec.conversation_id,
                            rec.project_id,
                            rec.memory_type,
                            rec.key,
                            rec.content,
                            rec.importance,
                            rec.verification_status in {"user_verified", "system_confirmed"},
                            rec.enabled,
                            rec.vector_id,
                            json.dumps({
                                **rec.metadata,
                                "source_type": rec.source_type,
                                "source_reference": rec.source_reference,
                                "confidence": rec.confidence,
                                "verification_status": rec.verification_status,
                                "workflow_id": rec.workflow_id,
                                "agent_id": rec.agent_id,
                            }),
                            rec.expiration_at,
                        ),
                    )
            return True
        except Exception:
            return False
        finally:
            conn.close()

    def _pg_delete(self, memory_id: str, organization_id: str) -> None:
        conn = self._pg_connect()
        if conn is None:
            return
        try:
            with conn:
                with conn.cursor() as cur:
                    cur.execute(
                        'DELETE FROM "ConversationMemory" WHERE "id" = %s AND "organizationId" = %s',
                        (memory_id, organization_id),
                    )
        except Exception:
            pass
        finally:
            conn.close()

    def get_policy(self, *, user_id: str, organization_id: str) -> MemoryPolicyConfig:
        with self._lock:
            pol = self._policies.get(f"{organization_id}:{user_id}")
            if pol is None:
                pol = MemoryPolicyConfig(user_id=user_id, organization_id=organization_id)
                self._policies[f"{organization_id}:{user_id}"] = pol
            return pol

    def update_policy(self, policy: MemoryPolicyConfig) -> MemoryPolicyConfig:
        with self._lock:
            self._policies[f"{policy.organization_id}:{policy.user_id}"] = policy
            return policy

    def create(
        self,
        *,
        organization_id: str,
        user_id: str,
        content: str,
        memory_type: MemoryScope = "long_term",
        project_id: str | None = None,
        conversation_id: str | None = None,
        workflow_id: str | None = None,
        agent_id: str | None = None,
        source_type: str = "user",
        source_reference: str = "",
        importance: int = 5,
        verification_status: str = "user_verified",
        ttl_hours: int | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> tuple[MemoryRecord, list[str]]:
        pol = self.get_policy(user_id=user_id, organization_id=organization_id)
        if not pol.memory_enabled and memory_type != "working":
            raise MemoryAccessError("Optional memory collection is disabled by user policy.")

        clean_content = redact_sensitive_text(content)
        key = normalize_memory_key(clean_content)
        warnings: list[str] = []

        with self._lock:
            for existing in self._records.values():
                if (
                    existing.organization_id == organization_id
                    and existing.user_id == user_id
                    and existing.memory_type == memory_type
                    and existing.key == key
                ):
                    return existing, ["Duplicate memory prevented; returning existing record."]
                if (
                    existing.organization_id == organization_id
                    and existing.project_id == project_id
                    and existing.memory_type == memory_type
                    and detect_contradiction(existing.content, clean_content)
                ):
                    warnings.append(f"Potential contradiction detected with memory '{existing.memory_id}'.")

        exp_at: str | None = None
        if ttl_hours is not None and ttl_hours > 0:
            exp_at = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).isoformat()
        elif memory_type == "working":
            exp_at = (datetime.now(timezone.utc) + timedelta(hours=pol.working_ttl_hours)).isoformat()

        rec = MemoryRecord(
            organization_id=organization_id,
            user_id=user_id,
            project_id=project_id,
            conversation_id=conversation_id,
            workflow_id=workflow_id,
            agent_id=agent_id,
            memory_type=memory_type,
            key=key,
            content=clean_content,
            source_type=source_type,
            source_reference=source_reference,
            confidence=compute_confidence(source_type, verification_status),
            importance=max(1, min(10, importance)),
            verification_status=verification_status,  # type: ignore[arg-type]
            metadata=metadata or {},
            expiration_at=exp_at,
        )

        # Optional Qdrant vector indexing when real local embeddings are available
        if self.embedder.get_health().status == "READY":
            try:
                vec = self.embedder.embed([rec.content])[0]
                vid = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{organization_id}:{rec.memory_id}"))
                chunk = KnowledgeChunk(
                    chunk_id=rec.memory_id,
                    document_id=rec.memory_id,
                    organization_id=organization_id,
                    chunk_index=0,
                    content=rec.content,
                    source_metadata={"memory_type": rec.memory_type, "user_id": user_id},
                    content_checksum=key,
                )
                self.qdrant.upsert_chunks([chunk], [vec])
                rec.vector_id = vid
            except (EmbeddingError, Exception):
                pass

        with self._lock:
            self._records[rec.memory_id] = rec
        self._pg_upsert(rec)
        return rec, warnings

    def purge_expired(self) -> int:
        now = datetime.now(timezone.utc)
        removed = 0
        with self._lock:
            expired_ids = []
            for mid, rec in self._records.items():
                if rec.expiration_at:
                    try:
                        if datetime.fromisoformat(rec.expiration_at) <= now:
                            expired_ids.append((mid, rec.organization_id))
                    except Exception:
                        continue
            for mid, org_id in expired_ids:
                self._records.pop(mid, None)
                self._pg_delete(mid, org_id)
                try:
                    self.qdrant.delete_document(organization_id=org_id, document_id=mid)
                except Exception:
                    pass
                removed += 1
        return removed

    def list_memories(
        self,
        *,
        organization_id: str,
        user_id: str,
        memory_type: MemoryScope | None = None,
        project_id: str | None = None,
    ) -> list[MemoryRecord]:
        self.purge_expired()
        with self._lock:
            out = [
                r for r in self._records.values()
                if r.organization_id == organization_id
                and r.user_id == user_id
                and (not memory_type or r.memory_type == memory_type)
                and (not project_id or r.project_id == project_id)
            ]
        out.sort(key=lambda r: (r.importance, r.updated_at), reverse=True)
        return out

    def get(self, *, memory_id: str, organization_id: str, user_id: str) -> MemoryRecord | None:
        self.purge_expired()
        with self._lock:
            rec = self._records.get(memory_id)
            if rec is None:
                return None
            if rec.organization_id != organization_id or rec.user_id != user_id:
                raise MemoryAccessError("Cross-user or cross-organization memory access denied.")
            rec.last_accessed_at = datetime.now(timezone.utc).isoformat()
            return rec

    def update(
        self,
        *,
        memory_id: str,
        organization_id: str,
        user_id: str,
        content: str | None = None,
        importance: int | None = None,
        enabled: bool | None = None,
    ) -> MemoryRecord | None:
        rec = self.get(memory_id=memory_id, organization_id=organization_id, user_id=user_id)
        if rec is None:
            return None
        with self._lock:
            if content is not None:
                rec.content = redact_sensitive_text(content)
                rec.key = normalize_memory_key(rec.content)
            if importance is not None:
                rec.importance = max(1, min(10, importance))
            if enabled is not None:
                rec.enabled = enabled
            rec.updated_at = datetime.now(timezone.utc).isoformat()
            self._records[memory_id] = rec
        self._pg_upsert(rec)
        return rec

    def delete(self, *, memory_id: str, organization_id: str, user_id: str) -> bool:
        rec = self.get(memory_id=memory_id, organization_id=organization_id, user_id=user_id)
        if rec is None:
            return False
        with self._lock:
            self._records.pop(memory_id, None)
        self._pg_delete(memory_id, organization_id)
        try:
            self.qdrant.delete_document(organization_id=organization_id, document_id=memory_id)
        except Exception:
            pass
        return True

    def consolidate(self, *, organization_id: str, user_id: str) -> dict[str, Any]:
        self.purge_expired()
        with self._lock:
            scoped = [
                r for r in self._records.values()
                if r.organization_id == organization_id and r.user_id == user_id
            ]
            seen_keys: dict[str, MemoryRecord] = {}
            deduped = 0
            for r in scoped:
                k = f"{r.memory_type}:{r.key}"
                if k in seen_keys:
                    self._records.pop(r.memory_id, None)
                    deduped += 1
                else:
                    seen_keys[k] = r
        return {"consolidated": deduped, "remaining": len(seen_keys)}

    def search(
        self,
        *,
        query: str,
        organization_id: str,
        user_id: str,
        memory_type: MemoryScope | None = None,
        project_id: str | None = None,
        top_k: int = 5,
    ) -> MemorySearchResult:
        candidates = [
            r for r in self.list_memories(
                organization_id=organization_id,
                user_id=user_id,
                memory_type=memory_type,
                project_id=project_id,
            )
            if r.enabled
        ]
        methods: list[str] = []
        dense_scores: dict[str, float] = {}
        if self.embedder.get_health().status == "READY" and candidates:
            try:
                q_vec = self.embedder.embed([query])[0]
                for item in self.qdrant.search_vectors(organization_id=organization_id, query_vector=q_vec, top_k=top_k * 2):
                    cid = str((item.get("payload") or {}).get("chunk_id") or "")
                    dense_scores[cid] = round(max(0.0, float(item.get("score") or 0.0)), 4)
                methods.append("dense_vector")
            except Exception:
                pass

        q_terms = set(_WORD_RE.findall((query or "").lower()))
        hits: list[MemorySearchHit] = []
        if candidates and q_terms:
            methods.append("bm25_lexical")
        for r in candidates:
            r_terms = _WORD_RE.findall(r.content.lower())
            overlap = len(q_terms & set(r_terms)) / max(1, len(q_terms))
            imp_boost = (r.importance / 10.0) * 0.2
            d_s = dense_scores.get(r.memory_id, 0.0)
            score = round(0.55 * d_s + 0.45 * overlap + imp_boost, 4) if dense_scores else round(overlap + imp_boost, 4)
            if overlap > 0 or d_s > 0:
                hits.append(
                    MemorySearchHit(
                        memory=r,
                        score=score,
                        retrieval_method="hybrid_dense_bm25" if d_s > 0 else "bm25_lexical",
                        reason=f"Matched scope={r.memory_type}, importance={r.importance}, source={r.source_type}",
                    )
                )
        hits.sort(key=lambda h: h.score, reverse=True)
        return MemorySearchResult(
            query=query,
            organization_id=organization_id,
            hits=hits[:top_k],
            methods_executed=methods,
            lexical_fallback_used=("dense_vector" not in methods),
        )

    def export_user_memories(self, *, organization_id: str, user_id: str) -> dict[str, Any]:
        items = self.list_memories(organization_id=organization_id, user_id=user_id)
        return {
            "organization_id": organization_id,
            "user_id": user_id,
            "count": len(items),
            "policy": self.get_policy(user_id=user_id, organization_id=organization_id).model_dump(),
            "memories": [m.model_dump() for m in items],
        }
