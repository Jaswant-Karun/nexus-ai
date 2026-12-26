"""Organization-isolated Qdrant REST index manager."""

from __future__ import annotations

import os
import uuid
from typing import Any

import httpx

from knowledge.schemas import KnowledgeChunk


class QdrantIndexManager:
    """Manages Qdrant collection initialization, org-filtered search, upsert, and deletion."""

    def __init__(self, *, collection: str = "nexus_knowledge", vector_dim: int = 384) -> None:
        self.collection = collection
        self.vector_dim = vector_dim

    def _base_url(self) -> str:
        return os.getenv("QDRANT_URL", "http://127.0.0.1:6333").strip().rstrip("/")

    def _headers(self) -> dict[str, str]:
        h = {"Content-Type": "application/json"}
        key = os.getenv("QDRANT_API_KEY", "").strip()
        if key:
            h["api-key"] = key
        return h

    def _request(self, method: str, path: str, *, json_body: dict[str, Any] | None = None) -> httpx.Response:
        with httpx.Client(timeout=10.0) as client:
            return client.request(method, f"{self._base_url()}{path}", headers=self._headers(), json=json_body)

    def health(self) -> dict[str, Any]:
        try:
            r = self._request("GET", "/readyz")
            col_res = self._request("GET", f"/collections/{self.collection}")
            col_info = col_res.json().get("result") if col_res.status_code == 200 else None
            return {
                "reachable": 200 <= r.status_code < 300,
                "collection": self.collection,
                "collection_exists": col_res.status_code == 200,
                "points_count": (col_info or {}).get("points_count", 0),
                "vector_dim": self.vector_dim,
            }
        except Exception as exc:
            return {
                "reachable": False,
                "collection": self.collection,
                "collection_exists": False,
                "points_count": 0,
                "vector_dim": self.vector_dim,
                "error": str(exc),
            }

    def ensure_collection(self) -> None:
        res = self._request("GET", f"/collections/{self.collection}")
        if res.status_code == 200:
            vectors = (res.json().get("result") or {}).get("config", {}).get("params", {}).get("vectors")
            size = vectors.get("size") if isinstance(vectors, dict) else None
            if isinstance(size, int) and size != self.vector_dim:
                raise ValueError(f"Qdrant collection '{self.collection}' has dim {size}, expected {self.vector_dim}.")
            return
        create = self._request(
            "PUT",
            f"/collections/{self.collection}",
            json_body={"vectors": {"size": self.vector_dim, "distance": "Cosine"}},
        )
        if create.status_code >= 400:
            raise RuntimeError(f"Failed to create Qdrant collection '{self.collection}': {create.text}")

    def upsert_chunks(self, chunks: list[KnowledgeChunk], vectors: list[list[float]]) -> int:
        if not chunks:
            return 0
        self.ensure_collection()
        points = []
        for chunk, vec in zip(chunks, vectors):
            pid = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{chunk.organization_id}:{chunk.chunk_id}"))
            points.append({
                "id": pid,
                "vector": vec,
                "payload": {
                    "chunk_id": chunk.chunk_id,
                    "document_id": chunk.document_id,
                    "organization_id": chunk.organization_id,
                    "chunk_index": chunk.chunk_index,
                    "content": chunk.content,
                    "page_number": chunk.page_number,
                    "section_heading": chunk.section_heading,
                    "document_name": chunk.source_metadata.get("document_name", ""),
                },
            })
        res = self._request("PUT", f"/collections/{self.collection}/points?wait=true", json_body={"points": points})
        if res.status_code >= 400:
            raise RuntimeError(f"Qdrant upsert failed: {res.text}")
        return len(points)

    def search_vectors(
        self,
        *,
        organization_id: str,
        query_vector: list[float],
        top_k: int = 8,
        document_id: str | None = None,
    ) -> list[dict[str, Any]]:
        must: list[dict[str, Any]] = [{"key": "organization_id", "match": {"value": organization_id}}]
        if document_id:
            must.append({"key": "document_id", "match": {"value": document_id}})

        res = self._request(
            "POST",
            f"/collections/{self.collection}/points/search",
            json_body={
                "vector": query_vector,
                "limit": top_k,
                "with_payload": True,
                "filter": {"must": must},
            },
        )
        if res.status_code == 404:
            return []
        if res.status_code >= 400:
            raise RuntimeError(f"Qdrant search failed: {res.text}")
        return res.json().get("result") or []

    def delete_document(self, *, organization_id: str, document_id: str) -> None:
        res = self._request(
            "POST",
            f"/collections/{self.collection}/points/delete?wait=true",
            json_body={
                "filter": {
                    "must": [
                        {"key": "organization_id", "match": {"value": organization_id}},
                        {"key": "document_id", "match": {"value": document_id}},
                    ]
                }
            },
        )
        if res.status_code not in (200, 404) and res.status_code >= 400:
            raise RuntimeError(f"Qdrant delete failed: {res.text}")
