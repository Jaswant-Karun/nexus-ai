from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[2]
API_ROOT = REPO_ROOT / "backend" / "api"
AI_SERVICE_ROOT = REPO_ROOT / "backend" / "ai-service"


def _clear_colliding_modules() -> None:
    for mod_name in list(sys.modules):
        if mod_name in {"main", "config"} or mod_name.startswith(("schemas", "services", "routers", "providers", "vector_search", "embeddings", "reranking")):
            del sys.modules[mod_name]


class RagPipelineTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        os.environ["RAG_SQLITE_PATH"] = str(Path(self._tmp.name) / "test_rag.db")
        os.environ["DISABLE_RAG_VECTOR_SYNC"] = "1"

        _clear_colliding_modules()
        if str(API_ROOT) not in sys.path:
            sys.path.insert(0, str(API_ROOT))

        from schemas.documents import DocumentIngestRequest, RagQaRequest
        from services.rag_service import (
            answer_rag_question,
            delete_document,
            ingest_document,
            ingest_uploaded_file,
            list_documents,
            search_documents,
        )

        self.DocumentIngestRequest = DocumentIngestRequest
        self.RagQaRequest = RagQaRequest
        self.ingest_document = ingest_document
        self.ingest_uploaded_file = ingest_uploaded_file
        self.list_documents = list_documents
        self.delete_document = delete_document
        self.search_documents = search_documents
        self.answer_rag_question = answer_rag_question

    def tearDown(self) -> None:
        os.environ.pop("RAG_SQLITE_PATH", None)
        os.environ.pop("DISABLE_RAG_VECTOR_SYNC", None)
        self._tmp.cleanup()

    def test_persistent_ingest_bm25_irrelevance_filter_and_delete(self) -> None:
        res = self.ingest_document(
            self.DocumentIngestRequest(
                name="cloud-notes.md",
                content="AWS and Azure provide cloud infrastructure for AI SaaS platforms. Budget and latency are key decision factors.",
                organization_id="org_test_1",
            )
        )
        self.assertEqual(res.status, "indexed")
        self.assertEqual(len(self.list_documents("org_test_1")), 1)

        matches = self.search_documents("Azure AI platform budget", limit=3, organization_id="org_test_1")
        self.assertTrue(matches)
        self.assertEqual(matches[0].source, "cloud-notes.md")

        # Irrelevant query must NOT return unrelated document as evidence
        unrelated = self.search_documents("medieval tapestry weaving loom techniques", limit=3, organization_id="org_test_1")
        self.assertEqual(unrelated, [])

        # Multi-format CSV & JSON upload ingestion + security scan blocking EICAR
        csv_res = self.ingest_uploaded_file(
            "metrics.csv",
            "text/csv",
            b"region,latency_ms,status\nap-south,42,healthy\n",
            organization_id="org_test_1",
        )
        self.assertGreaterEqual(csv_res.chunk_count, 1)
        csv_hits = self.search_documents("ap-south latency healthy", limit=2, organization_id="org_test_1")
        self.assertEqual(csv_hits[0].source, "metrics.csv")

        with self.assertRaises(ValueError):
            self.ingest_uploaded_file(
                "bad.txt",
                "text/plain",
                b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
                organization_id="org_test_1",
            )

        # Deletion cleans DB chunks and stops retrieval
        self.assertTrue(self.delete_document(res.document_id, organization_id="org_test_1"))
        after_del = self.search_documents("Azure AI platform budget", limit=3, organization_id="org_test_1")
        self.assertEqual([h for h in after_del if h.document_id == res.document_id], [])

    def test_grounded_qa_with_citations_and_no_fabrication(self) -> None:
        self.ingest_document(
            self.DocumentIngestRequest(
                name="security-policy.md",
                content="All API tokens must be hashed using SHA-256 and rotated every 90 days.",
                organization_id="org_qa",
            )
        )
        from providers.base import ProviderResponse

        with patch(
            "providers.client.complete",
            return_value=ProviderResponse(
                content="API tokens are hashed with SHA-256 and rotated every 90 days [1].",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=42,
            ),
        ):
            qa = self.answer_rag_question(self.RagQaRequest(query="How are API tokens rotated?", organization_id="org_qa"))
        self.assertTrue(qa.grounded)
        self.assertEqual(len(qa.citations), 1)
        self.assertEqual(qa.citations[0].source, "security-policy.md")

        ungrounded = self.answer_rag_question(self.RagQaRequest(query="quantum gravity black hole entropy", organization_id="org_qa"))
        self.assertFalse(ungrounded.grounded)
        self.assertEqual(ungrounded.citations, [])

    def test_qdrant_rest_index_hybrid_rerank_delete_and_embedding_fallback(self) -> None:
        _clear_colliding_modules()
        if str(API_ROOT) in sys.path:
            sys.path.remove(str(API_ROOT))
        if str(AI_SERVICE_ROOT) in sys.path:
            sys.path.remove(str(AI_SERVICE_ROOT))
        sys.path.insert(0, str(AI_SERVICE_ROOT))

        from providers.base import EmbeddingResult, ProviderError
        from providers.client import get_gateway
        from schemas.vector_search import DeleteRequest, HybridSearchRequest, IndexRequest
        from vector_search.qdrant_store import delete_documents, hybrid_search, index_documents

        # 1. Verify unified embedding provider fallback (Gemini -> OpenAI)
        gw = get_gateway()
        gemini_adapter = gw.get_adapter("gemini")
        openai_adapter = gw.get_adapter("openai")
        calls: list[str] = []

        def fail_gemini(texts, model):
            calls.append(f"gemini:{model}")
            raise ProviderError(429, "Gemini quota exceeded", provider="gemini", retryable=True)

        def ok_openai(texts, model):
            calls.append(f"openai:{model}")
            return EmbeddingResult(
                embeddings=[[0.6, 0.8] for _ in texts],
                model=model,
                provider="openai",
                dimensions=2,
                total_tokens=12,
            )

        # 2. Verify Qdrant REST HTTP upsert -> hybrid+rerank search -> delete without qdrant_client binary
        qdrant_calls: list[tuple[str, str, dict | None]] = []

        class _FakeResp:
            def __init__(self, status_code: int, payload: dict):
                self.status_code = status_code
                self._payload = payload
                self.text = json.dumps(payload)

            def json(self):
                return self._payload

        def fake_qdrant_request(method: str, path: str, *, json_body=None, timeout_s=15.0):
            qdrant_calls.append((method, path, json_body))
            if method == "GET" and path.startswith("/collections/"):
                return _FakeResp(404, {})
            if method == "PUT" and path.startswith("/collections/nexus_docs_org1"):
                return _FakeResp(200, {"status": "ok"})
            if method == "POST" and path.endswith("/points/search"):
                return _FakeResp(
                    200,
                    {
                        "result": [
                            {
                                "id": "pt-1",
                                "score": 0.91,
                                "payload": {
                                    "text": "Solar trickle charging reduces diesel generator cost by 60%.",
                                    "documentId": "doc_1",
                                    "title": "field-guide.md",
                                },
                            }
                        ]
                    },
                )
            if method == "POST" and path.endswith("/points/delete"):
                return _FakeResp(200, {"status": "ok"})
            return _FakeResp(200, {})

        with (
            patch.dict(os.environ, {"GOOGLE_AI_API_KEY": "g-test", "OPENAI_API_KEY": "o-test"}, clear=False),
            patch.object(gemini_adapter, "embed", side_effect=fail_gemini),
            patch.object(openai_adapter, "embed", side_effect=ok_openai),
            patch("vector_search.qdrant_store._qdrant_request", side_effect=fake_qdrant_request),
        ):
            idx_res = index_documents(
                IndexRequest(
                    collection="nexus_docs_org1",
                    documents=["Solar trickle charging reduces diesel generator cost by 60%."],
                    ids=["pt-1"],
                    metadata=[{"documentId": "doc_1", "title": "field-guide.md"}],
                )
            )
            self.assertEqual(idx_res.indexed, 1)
            self.assertEqual(idx_res.provider_used, "openai")
            self.assertEqual(idx_res.dimensions, 2)
            self.assertTrue(any(c.startswith("gemini:") for c in calls))
            self.assertTrue(any(c.startswith("openai:") for c in calls))

            hyb = hybrid_search(
                HybridSearchRequest(
                    collection="nexus_docs_org1",
                    query="solar diesel cost",
                    top_k=3,
                    rerank=True,
                    filters={"organizationId": "org1"},
                )
            )
            self.assertTrue(hyb.reranked)
            self.assertEqual(len(hyb.hits), 1)
            self.assertIn("rerank_score", hyb.hits[0].metadata)

            del_res = delete_documents(DeleteRequest(collection="nexus_docs_org1", filter_key="documentId", filter_value="doc_1"))
            self.assertEqual(del_res["status"], "deleted")
            self.assertTrue(any(p.endswith("/points/delete?wait=true") for _, p, _ in qdrant_calls))


if __name__ == "__main__":
    unittest.main()
