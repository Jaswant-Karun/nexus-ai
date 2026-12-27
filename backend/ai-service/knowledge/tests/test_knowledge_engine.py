"""Tests for NEXUS Local RAG & Knowledge Engine (Milestone 7)."""

from __future__ import annotations

import io
import json
import socket
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[4]
AI_SERVICE_DIR = REPO_ROOT / "backend" / "ai-service"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.append(str(AI_SERVICE_DIR))

import agents as _agents_pkg  # noqa: E402
if str(REPO_ROOT / "agents") not in _agents_pkg.__path__:
    _agents_pkg.__path__.append(str(REPO_ROOT / "agents"))

from agents.communication.event_bus import InternalEventBus  # noqa: E402
from agents.communication.message import InternalMessage  # noqa: E402
from agents.communication.message_types import MessageType  # noqa: E402
from awse.engine import AwseEngine  # noqa: E402
from knowledge.embedder import EmbeddingError, LocalEmbeddingEngine  # noqa: E402
from knowledge.engine import KnowledgeAccessError, LocalKnowledgeEngine  # noqa: E402
from knowledge.ingestion import DocumentIngestionError  # noqa: E402
from knowledge.qdrant_index import QdrantIndexManager  # noqa: E402


def _make_minimal_docx_bytes(text: str) -> bytes:
    import docx

    d = docx.Document()
    d.add_heading("Architecture Overview", level=1)
    d.add_paragraph(text)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def _make_minimal_pdf_bytes(text: str) -> bytes:
    # Valid single-page minimal PDF with extractable text
    stream = f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode("latin-1")
    objs = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n".encode("latin-1") + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for o in objs:
        offsets.append(len(out))
        out.extend(o)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(f"trailer << /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1"))
    return bytes(out)


class TestMilestone7KnowledgeEngine(unittest.TestCase):
    def test_1_to_7_all_formats_and_invalid_rejection(self) -> None:
        eng = LocalKnowledgeEngine()
        for fname, content in [
            ("spec.pdf", _make_minimal_pdf_bytes("Qdrant hybrid retrieval works offline")),
            ("spec.docx", _make_minimal_docx_bytes("DOCX clinic privacy architecture uses RBAC.")),
            ("notes.txt", b"PostgreSQL port 5433 avoids native Postgres collision."),
            ("readme.md", b"# Security\nJWT access tokens expire in 15 minutes."),
            ("data.json", json.dumps({"service": "nexus", "offline": True}).encode("utf-8")),
            ("metrics.csv", b"metric,value\nlatency_ms,4.2\n"),
        ]:
            doc = eng.ingest_document(organization_id="org_1", owner_id="u1", filename=fname, content=content)
            self.assertEqual(doc.processing_status, "processed", f"Failed on {fname}: {doc.error}")
            self.assertGreaterEqual(doc.chunk_count, 1)

        with self.assertRaises(DocumentIngestionError):
            eng.ingest_document(organization_id="org_1", owner_id="u1", filename="bad.exe", content=b"MZ")
        with self.assertRaises(DocumentIngestionError):
            eng.ingest_document(organization_id="org_1", owner_id="u1", filename="../evil.txt", content=b"hi")

    def test_10_12_13_dedup_missing_embedder_and_dim_mismatch(self) -> None:
        import tempfile
        missing_emb = LocalEmbeddingEngine(models_dir=Path(tempfile.mkdtemp()))
        eng = LocalKnowledgeEngine(embedder=missing_emb)
        d1 = eng.ingest_document(organization_id="org_1", owner_id="u1", filename="dup.txt", content=b"Unique content 123")
        d2 = eng.ingest_document(organization_id="org_1", owner_id="u1", filename="dup.txt", content=b"Unique content 123")
        self.assertEqual(d1.document_id, d2.document_id)
        self.assertEqual(d1.embedding_model, "EMBEDDING_MODEL_NOT_AVAILABLE")

        bad_emb = LocalEmbeddingEngine(expected_dim=384, custom_encoder=lambda texts: [[0.1, 0.2] for _ in texts])
        with self.assertRaises(EmbeddingError) as ctx:
            bad_emb.embed(["hello"])
        self.assertEqual(ctx.exception.code, "EMBEDDING_DIMENSION_MISMATCH")

    def test_16_19_20_23_25_lexical_citations_isolation_and_offline(self) -> None:
        eng = LocalKnowledgeEngine()
        eng.ingest_document(
            organization_id="org_a",
            owner_id="u1",
            filename="hipaa.md",
            content=b"# HIPAA Compliance\nClinic platforms must encrypt patient records at rest and enforce RBAC.",
        )

        with patch.object(socket, "create_connection", side_effect=AssertionError("Offline forbidden")):
            ans = eng.retrieve_grounded(query="HIPAA encrypt patient records", organization_id="org_a")
            self.assertTrue(ans.sufficient_evidence)
            self.assertTrue(ans.lexical_fallback_used)
            self.assertEqual(ans.citations[0].document_name, "hipaa.md")

            insuff = eng.retrieve_grounded(query="quantum superconducting qubit", organization_id="org_a")
            self.assertFalse(insuff.sufficient_evidence)

            # Org isolation
            cross = eng.retrieve_grounded(query="HIPAA encrypt patient records", organization_id="org_b")
            self.assertFalse(cross.sufficient_evidence)

    def test_26_27_agent_bus_and_awse_integration(self) -> None:
        bus = InternalEventBus()
        eng = LocalKnowledgeEngine(event_bus=bus)
        eng.ingest_document(organization_id="org_1", owner_id="u1", filename="rag.txt", content=b"Local RAG uses BM25 and Qdrant.")
        responses: list[InternalMessage] = []
        bus.subscribe("research", lambda m: responses.append(m), message_types={MessageType.KNOWLEDGE_RESPONSE})

        bus.publish(
            InternalMessage(
                workflow_id="wf_k",
                execution_id="ex_k",
                sender_agent="research",
                receiver_agent="knowledge",
                message_type=MessageType.KNOWLEDGE_REQUEST,
                payload={"query": "Local RAG Qdrant", "organization_id": "org_1"},
            )
        )
        self.assertEqual(len(responses), 1)
        self.assertTrue(responses[0].payload["sufficient_evidence"])

        awse_rec = AwseEngine().plan(
            task_text="Retrieve knowledge base documents on HIPAA and summarize",
            organization_id="org_1",
            user_id="u1",
        )
        self.assertIn("knowledge", awse_rec.plan.selected_agents)

    def test_14_15_21_real_qdrant_indexing_search_and_delete(self) -> None:
        # Real Qdrant integration test using deterministic unit-norm test vectors against live localhost:6333
        qdrant = QdrantIndexManager(collection="nexus_test_m7", vector_dim=8)
        if not qdrant.health().get("reachable"):
            self.skipTest("Live Qdrant not reachable on localhost:6333")

        def _det_vec(texts: list[str]) -> list[list[float]]:
            out = []
            for t in texts:
                v = [0.0] * 8
                for ch in t.lower():
                    v[ord(ch) % 8] += 1.0
                norm = sum(x * x for x in v) ** 0.5 or 1.0
                out.append([x / norm for x in v])
            return out

        eng = LocalKnowledgeEngine(
            embedder=LocalEmbeddingEngine(expected_dim=8, custom_encoder=_det_vec),
            qdrant=qdrant,
        )
        doc = eng.ingest_document(
            organization_id="org_qtest",
            owner_id="u1",
            filename="qdrant_live.txt",
            content=b"Qdrant cosine vector similarity works offline in Docker.",
        )
        self.assertEqual(doc.processing_status, "processed")
        res = eng.search(query="Qdrant cosine vector similarity", organization_id="org_qtest")
        self.assertIn("dense_vector", res.methods_executed)
        self.assertFalse(res.lexical_fallback_used)
        self.assertGreaterEqual(len(res.hits), 1)

        # Clean up vectors & doc
        self.assertTrue(eng.delete_document(organization_id="org_qtest", document_id=doc.document_id))


if __name__ == "__main__":
    unittest.main()
