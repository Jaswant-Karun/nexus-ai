from __future__ import annotations

import importlib.util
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
        self.assertEqual(get_agent_metrics("recommendation")["total_executions"], 2)

    def test_permissions_and_failure_isolation_when_no_candidates(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "recommend", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )
        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "bad input", provider="gemini", retryable=False),
        ):
            failed = agent.execute({"task": "Recommend database", "max_retries": 0})
        self.assertEqual(failed.status, "failed")


if __name__ == "__main__":
    unittest.main()
