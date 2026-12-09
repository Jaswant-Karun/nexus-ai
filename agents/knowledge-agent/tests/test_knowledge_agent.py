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

_MOD_PATH = _AGENTS_DIR / "knowledge-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_knowledge_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestKnowledgeAgent(unittest.TestCase):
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

    def test_grounded_citations_and_empty_docs_handling(self) -> None:
        agent = _MOD.create_agent()
        empty_res = agent.execute({"task": "What is the token TTL?"})
        self.assertTrue(empty_res.success)
        self.assertEqual(empty_res.data["sources"], [])
        self.assertIn("No grounded documents", empty_res.answer)

        mock_resp = ProviderResponse(
            content="Access tokens rotate every 15 minutes [Doc 1] while refresh tokens last 7 days [Doc 2].",
            model="gemini-2.5-flash",
            provider="gemini",
            total_tokens=88,
        )
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute(
                {
                    "task": "What is the token rotation policy?",
                    "documents": ["Access tokens expire in 15m.", "Refresh tokens expire in 7d."],
                }
            )
        self.assertTrue(res.success)
        self.assertEqual([s["doc_number"] for s in res.data["sources"]], [1, 2])
        self.assertGreaterEqual(len(res.logs), 3)
        self.assertEqual(get_agent_metrics("knowledge")["total_executions"], 2)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "Q", "caller_permissions": ["other:perm"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="[Doc 1]", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "Q", "documents": ["fact"], "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(
                agent.execute({"task": "Q", "documents": ["fact"], "max_retries": 0}).status,
                "failed",
            )


if __name__ == "__main__":
    unittest.main()
