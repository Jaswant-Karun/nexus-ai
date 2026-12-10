from __future__ import annotations

import gc
import importlib
import os
import sys
import tempfile
import unittest
from pathlib import Path

API_DIR = Path(__file__).resolve().parents[2] / "backend" / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))


class KnowledgeGraphTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_file = Path(self._tmpdir.name) / "test_graph.db"
        os.environ["GRAPH_SQLITE_PATH"] = str(self._db_file)

        import services.knowledge_graph_service as kg_svc

        self.kg_svc = importlib.reload(kg_svc)

    def tearDown(self) -> None:
        os.environ.pop("GRAPH_SQLITE_PATH", None)
        gc.collect()
        self._tmpdir.cleanup()

    def test_persistent_entities_dedup_traversal_and_stats(self) -> None:
        from schemas.knowledge_graph import EntityCreateRequest, RelationshipCreateRequest

        ent_a = self.kg_svc.create_entity(
            EntityCreateRequest(
                label="PostgreSQL Engine",
                category="database",
                attributes={"version": "16"},
                source="spec.md",
                confidence=0.9,
                organization_id="org-alpha",
            )
        )
        # Duplicate label/category in same org should deduplicate and merge attributes
        ent_a_dup = self.kg_svc.create_entity(
            EntityCreateRequest(
                label="  postgresql   engine ",
                category="database",
                attributes={"pgvector": True},
                source="audit.md",
                confidence=0.95,
                organization_id="org-alpha",
            )
        )
        self.assertTrue(ent_a_dup.deduplicated)
        self.assertEqual(ent_a.id, ent_a_dup.id)
        self.assertEqual(ent_a_dup.attributes.get("version"), "16")
        self.assertTrue(ent_a_dup.attributes.get("pgvector"))
        self.assertAlmostEqual(ent_a_dup.confidence, 0.95)

        ent_b = self.kg_svc.create_entity(
            EntityCreateRequest(
                label="Qdrant Vector DB",
                category="database",
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        ent_c = self.kg_svc.create_entity(
            EntityCreateRequest(
                label="AWSE Orchestrator",
                category="system",
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        # Cross-org entity must remain isolated
        self.kg_svc.create_entity(
            EntityCreateRequest(
                label="Other Org Secret",
                category="system",
                organization_id="org-beta",
            )
        )

        self.kg_svc.create_relationship(
            RelationshipCreateRequest(
                subject_id=ent_c.id,
                predicate="persists_to",
                object_id=ent_a.id,
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        self.kg_svc.create_relationship(
            RelationshipCreateRequest(
                subject_id=ent_a.id,
                predicate="syncs_vectors_with",
                object_id=ent_b.id,
                source="spec.md",
                organization_id="org-alpha",
            )
        )

        # Simulate restart by reloading service module
        reloaded = importlib.reload(self.kg_svc)
        stats_alpha = reloaded.get_graph_stats(organization_id="org-alpha")
        self.assertEqual(stats_alpha.entity_count, 3)
        self.assertEqual(stats_alpha.relationship_count, 2)

        stats_beta = reloaded.get_graph_stats(organization_id="org-beta")
        self.assertEqual(stats_beta.entity_count, 1)
        self.assertEqual(stats_beta.relationship_count, 0)

        neighbors = reloaded.neighbours(ent_a.id, organization_id="org-alpha", direction="both")
        neighbor_labels = {n.entity.label for n in neighbors}
        self.assertIn("AWSE Orchestrator", neighbor_labels)
        self.assertIn("Qdrant Vector DB", neighbor_labels)

        ent_hits = reloaded.search_entities("Qdrant", organization_id="org-alpha")
        self.assertTrue(any(r.entity.id == ent_b.id for r in ent_hits))
        rel_hits = reloaded.search_relationships("Qdrant", organization_id="org-alpha")
        self.assertEqual(len(rel_hits), 1)


if __name__ == "__main__":
    unittest.main()
