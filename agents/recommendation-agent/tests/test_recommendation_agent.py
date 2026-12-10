from __future__ import annotations

import importlib.util
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

_ROOT = Path(__file__).resolve().parents[3]
_AGENTS_DIR = _ROOT / "agents"
_AI_SERVICE = _ROOT / "backend" / "ai-service"
for p in (str(_AGENTS_DIR), str(_AI_SERVICE)):
    if p not in sys.path:
        sys.path.insert(0, p)

from providers.base import EmbeddingResult, ProviderError, ProviderResponse  # noqa: E402
from shared.store import get_agent_metrics  # noqa: E402

_MOD_PATH = _AGENTS_DIR / "recommendation-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_recommendation_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestRecommendationAgent(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._prev_db = os.environ.get("AGENT_DB_PATH")
        os.environ["AGENT_DB_PATH"] = os.path.join(self._tmp.name, "agents.db")

    def tearDown(self) -> None:
        if self._prev_db is None:
            os.environ.pop("AGENT_DB_PATH", None)
        else:
            os.environ["AGENT_DB_PATH"] = self._prev_db
        self._tmp.cleanup()

    def test_dense_embedding_ranking_and_tf_cosine_fallback(self) -> None:
        agent = _MOD.create_agent()
        candidates = ["PostgreSQL relational store", "Qdrant vector database with filtering", "Redis pubsub cache"]

        emb_result = EmbeddingResult(
            embeddings=[
                [1.0, 0.0],
                [0.2, 0.9],
                [0.98, 0.05],
                [0.1, 0.95],
            ],
            model="text-embedding-004",
            provider="gemini",
            dimensions=2,
            total_tokens=24,
        )
        with patch.object(_MOD, "embed_texts", return_value=emb_result):
            dense_res = agent.execute(
                {"task": "vector database metadata filtering", "documents": candidates, "top_k": 2}
            )
        self.assertTrue(dense_res.success)
        self.assertEqual(len(dense_res.data["recommendations"]), 2)
        self.assertIn("Qdrant", dense_res.data["recommendations"][0]["text"])
        self.assertEqual(len(dense_res.data["alternatives"]), 2)
        self.assertIn("level", dense_res.data["uncertainty"])

        with patch.object(
            _MOD,
            "embed_texts",
            side_effect=ProviderError(503, "no embedding provider", provider="gemini"),
        ):
            fallback_res = agent.execute(
                {"task": "vector database metadata filtering", "documents": candidates, "top_k": 2}
            )
        self.assertTrue(fallback_res.success)
        self.assertEqual(fallback_res.data["model"], "tf-cosine")
        self.assertIn("Qdrant", fallback_res.data["recommendations"][0]["text"])
        self.assertEqual(fallback_res.data["uncertainty"]["level"], "high")
        self.assertEqual(get_agent_metrics("recommendation")["total_executions"], 2)

    def test_multi_criteria_comparison_returns_alternatives_tradeoffs_and_uncertainty(self) -> None:
        agent = _MOD.create_agent()
        compare_json = {
            "evaluation_criteria": [
                {"name": "Offline Resilience", "weight": 0.4, "description": "Works without stable internet"},
                {"name": "Operating Cost", "weight": 0.35, "description": "Recurring server/telemetry bills"},
                {"name": "Maintainability", "weight": 0.25, "description": "Operational simplicity"},
            ],
            "alternatives": [
                {
                    "name": "Local SQLite + SMS Sync",
                    "score": 8.6,
                    "pros": ["Survives multi-day network outages"],
                    "cons": ["Higher SMS gateway coordination"],
                    "risks": ["Device storage loss without SD backup"],
                    "evidence_alignment": "Aligned with 2G constraint",
                },
                {
                    "name": "Cloud REST Polling",
                    "score": 5.1,
                    "pros": ["Simple server logic"],
                    "cons": ["Fails in low-bandwidth dead zones"],
                    "risks": ["High battery drain on retries"],
                    "evidence_alignment": "Conflicts with rural connectivity gaps",
                },
            ],
            "trade_offs": ["SQLite + SMS trades real-time dashboards for guaranteed offline continuity."],
            "recommended_option": "Local SQLite + SMS Sync",
            "rationale": "Only candidate meeting intermittent 2G requirements.",
            "uncertainty": {
                "level": "medium",
                "reasons": ["Regional SMS carrier reliability not yet field-tested"],
                "missing_data": ["Local telecom tariff rates"],
            },
        }
        mock_resp = ProviderResponse(content=json.dumps(compare_json), model="gemini-2.5-flash", provider="gemini", total_tokens=115)
        with patch("shared.base.complete_json", return_value=(compare_json, mock_resp)):
            res = agent.execute(
                {
                    "task": "Compare synchronization architectures for rural telemetry",
                    "data": {"mode": "compare", "alternatives": ["Local SQLite + SMS Sync", "Cloud REST Polling"]},
                }
            )
        self.assertTrue(res.success)
        self.assertEqual(res.data["recommended_option"], "Local SQLite + SMS Sync")
        self.assertEqual(len(res.data["alternatives"]), 2)
        self.assertEqual(len(res.data["evaluation_criteria"]), 3)
        self.assertEqual(len(res.data["trade_offs"]), 1)
        self.assertEqual(res.data["uncertainty"]["level"], "medium")

    def test_permissions_and_failure_isolation_when_no_candidates(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "recommend", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )
        with patch(
            "shared.base.complete_json",
            side_effect=ProviderError(400, "bad input", provider="gemini", retryable=False),
        ):
            failed = agent.execute({"task": "Compare architecture A vs B", "max_retries": 0})
        self.assertEqual(failed.status, "failed")


if __name__ == "__main__":
    unittest.main()
