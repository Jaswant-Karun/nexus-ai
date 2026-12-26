"""Tests for NEXUS Milestone 4 training pipeline, 7 specialized models, and offline AWSE integration."""

from __future__ import annotations

import json
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

AI_SERVICE_DIR = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from local_engine.config import LocalEngineConfig  # noqa: E402
from local_engine.task_models import TaskModelRegistry  # noqa: E402
from training.datasets.nexus_datasets import (  # noqa: E402
    get_agent_selection_dataset,
    get_domain_dataset,
    get_intent_dataset,
    get_retrieval_dataset,
)
from training.pipelines.splitter import split_dataset  # noqa: E402
from training.trainers.train_all import _validate_dag, train_and_evaluate_all  # noqa: E402


class TestMilestone4SpecializedModels(unittest.TestCase):
    def test_1_2_dataset_validation_and_leakage_prevention(self) -> None:
        intent_data, _ = get_intent_dataset()
        tr, va, te = split_dataset(intent_data, labels=[y for _, y in intent_data], seed=42)
        self.assertEqual(len({x for x, _ in tr} & {x for x, _ in te}), 0)
        self.assertEqual(len({x for x, _ in va} & {x for x, _ in te}), 0)

        ret_data, _ = get_retrieval_dataset()
        tr_r, va_r, te_r = split_dataset(ret_data, seed=42, group_by_key=True)
        self.assertEqual(len({q for q, _, _ in tr_r} & {q for q, _, _ in te_r}), 0)
        self.assertEqual(len({q for q, _, _ in va_r} & {q for q, _, _ in te_r}), 0)

    def test_3_reproducible_training_and_serialization(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            report1 = train_and_evaluate_all(Path(tmp))
            report2 = train_and_evaluate_all(Path(tmp))
            self.assertEqual(
                report1["models"]["intent_classifier"]["metrics"],
                report2["models"]["intent_classifier"]["metrics"],
            )
            self.assertTrue((Path(tmp) / "classifiers" / "manifest.json").exists())
            self.assertTrue((Path(tmp) / "rerankers" / "retrieval_ranker_v1.joblib").exists())

    def test_4_to_18_all_seven_models_and_offline_inference(self) -> None:
        # Uses actual trained artifacts in repo models/ directory with outbound network disabled
        reg = TaskModelRegistry(LocalEngineConfig.from_env())
        status = reg.get_status()
        self.assertEqual(len(status["models"]), 7)
        self.assertTrue(all(m["installed"] for m in status["models"]))

        with patch.object(socket, "create_connection", side_effect=AssertionError("Network forbidden")):
            intent = reg.predict_intent("Create a 6-month roadmap to launch an offline healthcare scheduling app")
            self.assertIn("intent", intent)
            self.assertGreater(intent["confidence"], 0.0)

            low_conf = reg.predict_intent("zxqjv wplmk", threshold=0.95)
            self.assertEqual(low_conf["intent"], "unknown")
            self.assertTrue(low_conf["uncertain"])

            dom = reg.predict_domain("Build a HIPAA-compliant patient appointment scheduler for small clinics")
            self.assertTrue(len(dom["domains"]) >= 1)

            comp = reg.assess_complexity("Architect an offline-first multi-agent intelligence engine with custom trained classifiers and DAG validation.")
            self.assertIn(comp["complexity"], {"simple", "moderate", "complex", "expert"})

            agents = reg.recommend_agents("Research clinical privacy laws and generate an executive feasibility report")
            self.assertTrue(len(agents["agents"]) >= 1)

            wf = reg.plan_workflow("Analyze the feasibility of launching a low-cost AI healthcare appointment platform")
            self.assertTrue(wf["dag_valid"])
            self.assertTrue(len(wf["nodes"]) >= 3)

            ranked = reg.rank_documents(
                "PostgreSQL port conflict Docker",
                [
                    "Flutter uses Material 3 dark theme.",
                    "Native Windows PostgreSQL occupies port 5432; map Docker postgres to host port 5433.",
                ],
            )
            self.assertIn("5433", ranked[0]["passage"])

            qual = reg.evaluate_quality(
                "Analyze clinic risks",
                "Architecture: FastAPI + PostgreSQL [1]. Risks: HIPAA PHI mitigated via RBAC [2].",
                evidence_count=2,
            )
            self.assertIn(qual["quality"], {"pass", "needs_revision", "incomplete"})

    def test_dag_cycle_rejection(self) -> None:
        nodes = [{"id": "n1"}, {"id": "n2"}]
        self.assertFalse(_validate_dag(nodes, [("n1", "n2"), ("n2", "n1")]))
        self.assertTrue(_validate_dag(nodes, [("n1", "n2")]))


if __name__ == "__main__":
    unittest.main()
