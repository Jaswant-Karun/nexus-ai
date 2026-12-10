from __future__ import annotations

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
        self._tmpdir.cleanup()
        os.environ.pop("GRAPH_SQLITE_PATH", None)

    def test_persistent_entities_dedup_traversal_and_stats(self) -> None:
        from schemas.knowledge_graph import EntityCreateRequest, RelationshipCreateRequest

        ent_a = self.kg_svc.add_entity(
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
        ent_a_dup = self.kg_svc.add_entity(
            EntityCreateRequest(
                label="  postgresql   engine ",
                category="database",
                attributes={"pgvector": True},
                source="audit.md",
                confidence=0.95,
                organization_id="org-alpha",
            )
        )
        self.assertEqual(ent_a.id, ent_a_dup.id)
        self.assertEqual(ent_a_dup.attributes.get("version"), "16")
        self.assertTrue(ent_a_dup.attributes.get("pgvector"))
        self.assertAlmostEqual(ent_a_dup.confidence, 0.95)

        ent_b = self.kg_svc.add_entity(
            EntityCreateRequest(
                label="Qdrant Vector DB",
                category="database",
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        ent_c = self.kg_svc.add_entity(
            EntityCreateRequest(
                label="AWSE Orchestrator",
                category="system",
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        # Cross-org entity must remain isolated
        self.kg_svc.add_entity(
            EntityCreateRequest(
                label="Other Org Secret",
                category="system",
                organization_id="org-beta",
            )
        )

        self.kg_svc.add_relationship(
            RelationshipCreateRequest(
                subject_id=ent_c.id,
                predicate="persists_to",
                object_id=ent_a.id,
                source="spec.md",
                organization_id="org-alpha",
            )
        )
        self.kg_svc.add_relationship(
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
        self.assertEqual(stats_alpha.total_entities, 3)
        self.assertEqual(stats_alpha.total_relationships, 2)

        stats_beta = reloaded.get_graph_stats(organization_id="org-beta")
        self.assertEqual(stats_beta.total_entities, 1)
        self.assertEqual(stats_beta.total_relationships, 0)

        neighbors = reloaded.get_neighbours(ent_c.id, organization_id="org-alpha", depth=2)
        neighbor_labels = {n.entity.label for n in neighbors}
        self.assertIn("PostgreSQL Engine", neighbor_labels)
        self.assertIn("Qdrant Vector DB", neighbor_labels)

        res = reloaded.search_graph("Qdrant", organization_id="org-alpha")
        self.assertTrue(any(e.id == ent_b.id for e in res.entities))
        self.assertEqual(len(res.relationships), 1)


if __name__ == "__main__":
    unittest.main()
