from __future__ import annotations

import importlib.util
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

_ROOT = Path(__file__).resolve().parents[3]
_AGENTS_DIR = _ROOT / "agents"
_AI_SERVICE = _ROOT / "backend" / "ai-service"
for p in (str(_AGENTS_DIR), str(_AI_SERVICE)):
    if p not in sys.path:
        sys.path.insert(0, p)

from providers.base import ProviderError, ProviderResponse  # noqa: E402
from shared.store import get_agent_metrics  # noqa: E402

_MOD_PATH = _AGENTS_DIR / "search-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_search_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestSearchAgent(unittest.TestCase):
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

    def test_bm25_ranking_and_grounded_synthesis(self) -> None:
        mock_resp = ProviderResponse(
            content="Gateway enforces 60 req/min rate limiting [Result 1].",
            model="gemini-2.5-flash",
            provider="gemini",
            total_tokens=72,
        )
        agent = _MOD.create_agent()
        docs = [
            "Postgres runs migrations at startup.",
            "Gateway enforces 60 req/min rate limiting per token and retries upstream 503s.",
        ]
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute({"task": "rate limiting", "documents": docs, "top_k": 2})
        self.assertTrue(res.success)
        self.assertEqual(res.data["hits"][0]["id"], "1")
        self.assertIn("60 req/min", res.answer)
        self.assertEqual(get_agent_metrics("search")["total_executions"], 1)

        empty_res = agent.execute({"task": "anything"})
        self.assertTrue(empty_res.success)
        self.assertEqual(empty_res.data["hits"], [])

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "search", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "search", "documents": ["hit"], "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(
                agent.execute({"task": "search", "documents": ["hit"], "max_retries": 0}).status,
                "failed",
            )


if __name__ == "__main__":
    unittest.main()
