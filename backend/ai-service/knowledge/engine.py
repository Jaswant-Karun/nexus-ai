"""NEXUS Local Knowledge Engine managing ingestion, indexing, retrieval, and Milestone 5 event bus."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any

from agents.communication.event_bus import InternalEventBus
from agents.communication.message import InternalMessage
from agents.communication.message_types import MessageType
from knowledge.chunker import chunk_segments
from knowledge.context_builder import build_grounded_answer
from knowledge.embedder import EmbeddingError, LocalEmbeddingEngine
from knowledge.ingestion import (
    DocumentIngestionError,
    compute_checksum,
    extract_segments,
    sanitize_filename,
    validate_file,
)
from knowledge.qdrant_index import QdrantIndexManager
from knowledge.retrieval import retrieve_hybrid
from knowledge.schemas import ChunkStrategy, GroundedAnswer, KnowledgeChunk, KnowledgeDocument, RetrievalResult


class KnowledgeAccessError(PermissionError):
    pass


class LocalKnowledgeEngine:
    """Self-contained local RAG and knowledge lifecycle engine."""

    def __init__(
        self,
        *,
        embedder: LocalEmbeddingEngine | None = None,
        qdrant: QdrantIndexManager | None = None,
        event_bus: InternalEventBus | None = None,
    ) -> None:
        self.embedder = embedder or LocalEmbeddingEngine()
        self.qdrant = qdrant or QdrantIndexManager()
        self.event_bus = event_bus
        self._lock = threading.RLock()
        self._documents: dict[str, KnowledgeDocument] = {}
        self._chunks_by_doc: dict[str, list[KnowledgeChunk]] = {}
        self._raw_content: dict[str, bytes] = {}

        if self.event_bus is not None:
            self.event_bus.subscribe(
                "knowledge",
                self._on_bus_message,
                message_types={MessageType.KNOWLEDGE_REQUEST},
            )

    def _on_bus_message(self, msg: InternalMessage) -> None:
        if self.event_bus is None:
            return
        query = str(msg.payload.get("query") or "")
        org_id = str(msg.payload.get("organization_id") or "default")
        if not query:
            return
        grounded = self.retrieve_grounded(query=query, organization_id=org_id, top_k=int(msg.payload.get("top_k") or 5))
        self.event_bus.publish(
            InternalMessage(
                workflow_id=msg.workflow_id,
                execution_id=msg.execution_id,
                task_id=msg.task_id,
                sender_agent="knowledge",
                receiver_agent=msg.sender_agent,
                message_type=MessageType.KNOWLEDGE_RESPONSE,
                payload=grounded.model_dump(),
                correlation_id=msg.correlation_id,
                parent_message_id=msg.message_id,
            )
        )

    def ingest_document(
        self,
        *,
        organization_id: str,
        owner_id: str,
        filename: str,
        content: bytes,
        strategy: ChunkStrategy = "structure",
        chunk_size: int = 800,
        chunk_overlap: int = 120,
        metadata: dict[str, Any] | None = None,
    ) -> KnowledgeDocument:
        ftype = validate_file(filename, content)
        clean_name = sanitize_filename(filename)
        checksum = compute_checksum(content)

        with self._lock:
            for existing in self._documents.values():
                if existing.organization_id == organization_id and existing.checksum == checksum:
                    return existing

        doc = KnowledgeDocument(
            organization_id=organization_id,
            owner_id=owner_id,
            filename=clean_name,
            file_type=ftype,
            file_size=len(content),
            checksum=checksum,
            metadata=metadata or {},
        )

        try:
            segments = extract_segments(ftype, content)
            chunks = chunk_segments(
                document_id=doc.document_id,
                organization_id=organization_id,
                filename=clean_name,
                segments=segments,
                strategy=strategy,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
            )
            emb_health = self.embedder.get_health()
            if emb_health.status == "READY" and chunks:
                vectors = self.embedder.embed([c.content for c in chunks])
                doc.embedding_model = f"{emb_health.model_name}@{emb_health.version}"
                try:
                    self.qdrant.upsert_chunks(chunks, vectors)
                    doc.metadata["qdrant_indexed"] = True
                except ValueError:
                    raise
                except Exception as q_exc:
                    doc.metadata["qdrant_indexed"] = False
                    doc.metadata["qdrant_fallback_reason"] = str(q_exc)
            else:
                doc.embedding_model = "EMBEDDING_MODEL_NOT_AVAILABLE"

            doc.chunk_count = len(chunks)
            doc.processing_status = "processed"
            doc.updated_at = datetime.now(timezone.utc).isoformat()
        except (DocumentIngestionError, EmbeddingError, Exception) as exc:
            doc.processing_status = "failed"
            doc.error = str(exc)
            chunks = []

        with self._lock:
            self._documents[doc.document_id] = doc
            self._chunks_by_doc[doc.document_id] = chunks
            self._raw_content[doc.document_id] = content
        return doc

    def reprocess_document(
        self,
        *,
        organization_id: str,
        document_id: str,
        strategy: ChunkStrategy = "structure",
    ) -> KnowledgeDocument:
        doc = self.get_document(organization_id=organization_id, document_id=document_id)
        if doc is None:
            raise FileNotFoundError(f"Document '{document_id}' not found.")
        with self._lock:
            raw = self._raw_content.get(document_id)
        if raw is None:
            raise RuntimeError("Original document bytes unavailable for reprocessing.")
        try:
            self.qdrant.delete_document(organization_id=organization_id, document_id=document_id)
        except Exception:
            pass
        segments = extract_segments(doc.file_type, raw)
        chunks = chunk_segments(
            document_id=doc.document_id,
            organization_id=organization_id,
            filename=doc.filename,
            segments=segments,
            strategy=strategy,
        )
        emb_health = self.embedder.get_health()
        if emb_health.status == "READY" and chunks:
            vectors = self.embedder.embed([c.content for c in chunks])
            doc.embedding_model = f"{emb_health.model_name}@{emb_health.version}"
            try:
                self.qdrant.upsert_chunks(chunks, vectors)
                doc.metadata["qdrant_indexed"] = True
            except ValueError:
                raise
            except Exception as q_exc:
                doc.metadata["qdrant_indexed"] = False
                doc.metadata["qdrant_fallback_reason"] = str(q_exc)
        else:
            doc.embedding_model = "EMBEDDING_MODEL_NOT_AVAILABLE"
        doc.chunk_count = len(chunks)
        doc.processing_status = "processed"
        doc.error = None
        doc.updated_at = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._chunks_by_doc[document_id] = chunks
            self._documents[document_id] = doc
        return doc

    def list_documents(self, *, organization_id: str) -> list[KnowledgeDocument]:
        with self._lock:
            return [d for d in self._documents.values() if d.organization_id == organization_id]

    def get_document(self, *, organization_id: str, document_id: str) -> KnowledgeDocument | None:
        with self._lock:
            doc = self._documents.get(document_id)
            if doc is None:
                return None
            if doc.organization_id != organization_id:
                raise KnowledgeAccessError("Organization isolation violation on knowledge document.")
            return doc

    def delete_document(self, *, organization_id: str, document_id: str) -> bool:
        doc = self.get_document(organization_id=organization_id, document_id=document_id)
        if doc is None:
            return False
        try:
            self.qdrant.delete_document(organization_id=organization_id, document_id=document_id)
        except Exception:
            pass
        with self._lock:
            self._documents.pop(document_id, None)
            self._chunks_by_doc.pop(document_id, None)
            self._raw_content.pop(document_id, None)
        return True

    def search(
        self,
        *,
        query: str,
        organization_id: str,
        top_k: int = 5,
        document_id: str | None = None,
    ) -> RetrievalResult:
        with self._lock:
            all_chunks = [c for ch_list in self._chunks_by_doc.values() for c in ch_list]
            docs_by_id = dict(self._documents)
        return retrieve_hybrid(
            query=query,
            organization_id=organization_id,
            chunks=all_chunks,
            docs_by_id=docs_by_id,
            embedder=self.embedder,
            qdrant=self.qdrant,
            top_k=top_k,
            document_id=document_id,
        )

    def retrieve_grounded(
        self,
        *,
        query: str,
        organization_id: str,
        top_k: int = 5,
        document_id: str | None = None,
        use_llm: bool = False,
        local_engine: Any | None = None,
    ) -> GroundedAnswer:
        res = self.search(query=query, organization_id=organization_id, top_k=top_k, document_id=document_id)
        return build_grounded_answer(res, use_local_llm=use_llm, local_engine=local_engine)

    def statistics(self, *, organization_id: str) -> dict[str, Any]:
        docs = self.list_documents(organization_id=organization_id)
        return {
            "organization_id": organization_id,
            "documents_count": len(docs),
            "processed_count": sum(1 for d in docs if d.processing_status == "processed"),
            "failed_count": sum(1 for d in docs if d.processing_status == "failed"),
            "total_chunks": sum(d.chunk_count for d in docs),
            "total_bytes": sum(d.file_size for d in docs),
            "embedding_health": self.embedder.get_health().__dict__,
            "qdrant": self.qdrant.health(),
        }


_KNOWLEDGE_LOCK = threading.Lock()
_KNOWLEDGE_SINGLETON: LocalKnowledgeEngine | None = None


def get_knowledge_engine() -> LocalKnowledgeEngine:
    global _KNOWLEDGE_SINGLETON
    with _KNOWLEDGE_LOCK:
        if _KNOWLEDGE_SINGLETON is None:
            _KNOWLEDGE_SINGLETON = LocalKnowledgeEngine()
        return _KNOWLEDGE_SINGLETON
