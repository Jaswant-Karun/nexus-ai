"""Comprehensive tests for NEXUS Local Memory Engine, Knowledge Graph & Offline Operation (Milestone 8)."""

from __future__ import annotations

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

from agents.communication import AgentResult, InternalEventBus, InternalMessage, MessageType, WorkflowStepSpec  # noqa: E402
from awse.engine import AwseEngine  # noqa: E402
from knowledge.embedder import LocalEmbeddingEngine  # noqa: E402
from knowledge.qdrant_index import QdrantIndexManager  # noqa: E402
from memory.engine import LocalMemoryEngine  # noqa: E402
from memory.extractor import redact_sensitive_text  # noqa: E402
from memory.graph import GraphAccessError  # noqa: E402
from memory.schemas import MemoryPolicyConfig  # noqa: E402
from memory.store import LocalMemoryStore, MemoryAccessError  # noqa: E402


class TestMilestone8MemoryAndGraph(unittest.TestCase):
    def test_1_to_14_memory_lifecycle_dedup_contradiction_policy_and_export(self) -> None:
        store = LocalMemoryStore(enable_postgres=False)
        rec, warnings = store.create(
            organization_id="org_1",
            user_id="u1",
            content="We decided to enable PostgreSQL SSL in production.",
            memory_type="project",
            project_id="proj_1",
        )
        self.assertEqual(warnings, [])
        self.assertEqual(rec.confidence, 0.95)

        # Duplicate prevention
        dup, dup_w = store.create(
            organization_id="org_1",
            user_id="u1",
            content="We decided to enable PostgreSQL SSL in production.",
            memory_type="project",
            project_id="proj_1",
        )
        self.assertEqual(dup.memory_id, rec.memory_id)
        self.assertTrue(len(dup_w) >= 1)

        # Contradiction detection
        _, con_w = store.create(
            organization_id="org_1",
            user_id="u1",
            content="We decided to disable PostgreSQL SSL in production.",
            memory_type="project",
            project_id="proj_1",
        )
        self.assertTrue(any("contradiction" in w.lower() for w in con_w))

        # Update & export
        updated = store.update(memory_id=rec.memory_id, organization_id="org_1", user_id="u1", importance=9)
        self.assertIsNotNone(updated)
        assert updated is not None
        self.assertEqual(updated.importance, 9)
        exported = store.export_user_memories(organization_id="org_1", user_id="u1")
        self.assertGreaterEqual(exported["count"], 2)

        # Sensitive data redaction
        self.assertEqual(redact_sensitive_text("api_key=sk-1234567890abcdef"), "[REDACTED]=[REDACTED]")

        # Policy disable blocks optional memory collection
        store.update_policy(MemoryPolicyConfig(user_id="u1", organization_id="org_1", memory_enabled=False))
        with self.assertRaises(MemoryAccessError):
            store.create(organization_id="org_1", user_id="u1", content="Blocked preference", memory_type="long_term")

        # Cross-user / cross-org isolation
        with self.assertRaises(MemoryAccessError):
            store.get(memory_id=rec.memory_id, organization_id="org_2", user_id="u2")

        # Delete
        self.assertTrue(store.delete(memory_id=rec.memory_id, organization_id="org_1", user_id="u1"))

    def test_16_17_real_qdrant_memory_indexing_and_deletion(self) -> None:
        qdrant = QdrantIndexManager(collection="nexus_memory_test_m8", vector_dim=8)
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

        store = LocalMemoryStore(
            embedder=LocalEmbeddingEngine(expected_dim=8, custom_encoder=_det_vec),
            qdrant=qdrant,
            enable_postgres=False,
        )
        rec, _ = store.create(
            organization_id="org_m8",
            user_id="u1",
            content="Project memory uses Qdrant cosine vectors offline.",
            memory_type="project",
        )
        self.assertIsNotNone(rec.vector_id)
        res = store.search(query="Qdrant cosine vectors", organization_id="org_m8", user_id="u1")
        self.assertIn("dense_vector", res.methods_executed)
        self.assertTrue(store.delete(memory_id=rec.memory_id, organization_id="org_m8", user_id="u1"))

    def test_18_19_20_knowledge_graph_traversal_and_isolation(self) -> None:
        eng = LocalMemoryEngine(store=LocalMemoryStore(enable_postgres=False))
        p = eng.graph.create_or_merge_entity(organization_id="org_1", label="Clinic App", entity_type="Project")
        t = eng.graph.create_or_merge_entity(organization_id="org_1", label="PostgreSQL", entity_type="Technology")
        eng.graph.create_relationship(
            organization_id="org_1",
            source_id=p.entity_id,
            target_id=t.entity_id,
            relation_type="DEPENDS_ON",
        )
        trav = eng.graph.traverse(organization_id="org_1", entity_id=p.entity_id, max_depth=2)
        self.assertEqual(len(trav["nodes"]), 2)
        self.assertEqual(len(trav["edges"]), 1)

        with self.assertRaises(GraphAccessError):
            eng.graph.traverse(organization_id="org_2", entity_id=p.entity_id)

        self.assertTrue(eng.graph.delete_entity(organization_id="org_1", entity_id=p.entity_id))
        self.assertEqual(eng.graph.stats(organization_id="org_1")["relationships_count"], 0)

    def test_21_22_23_awse_bus_and_offline_operation(self) -> None:
        bus = InternalEventBus()
        mem_eng = LocalMemoryEngine(store=LocalMemoryStore(enable_postgres=False), event_bus=bus)
        mem_eng.store.create(
            organization_id="org_awse",
            user_id="u1",
            content="Constraint: clinic deployment must be low-cost and HIPAA compliant.",
            memory_type="project",
        )

        # Bus MEMORY_REQUEST -> MEMORY_RESPONSE
        bus_replies: list[InternalMessage] = []
        bus.subscribe("planner", lambda m: bus_replies.append(m), message_types={MessageType.MEMORY_RESPONSE})
        bus.publish(
            InternalMessage(
                sender_agent="planner",
                receiver_agent="memory",
                message_type=MessageType.MEMORY_REQUEST,
                payload={"query": "clinic HIPAA", "organization_id": "org_awse", "user_id": "u1"},
            )
        )
        self.assertEqual(len(bus_replies), 1)
        self.assertGreaterEqual(len(bus_replies[0].payload["hits"]), 1)

        # AWSE memory integration offline
        awse = AwseEngine(memory_engine=mem_eng)

        def _ok_step(step: WorkflowStepSpec, ctx) -> AgentResult:
            return AgentResult(success=True, agent_id=step.agent_id, task_id=step.step_id, execution_id=ctx.execution_id, output={"ok": True})

        with patch.object(socket, "create_connection", side_effect=AssertionError("Offline forbidden")):
            rec = awse.execute(
                task_text="Design a low-cost HIPAA clinic scheduler",
                organization_id="org_awse",
                user_id="u1",
                executor_fn=_ok_step,
            )
        self.assertEqual(rec.status, "completed")
        self.assertTrue(any("prior memory" in a.lower() for a in rec.plan.assumptions))
        wf_mems = mem_eng.store.list_memories(organization_id="org_awse", user_id="u1", memory_type="workflow")
        self.assertGreaterEqual(len(wf_mems), 1)


if __name__ == "__main__":
    unittest.main()
