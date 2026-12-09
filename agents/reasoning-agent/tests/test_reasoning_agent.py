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

_MOD_PATH = _AGENTS_DIR / "reasoning-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_reasoning_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestReasoningAgent(unittest.TestCase):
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

    def test_cot_and_self_consistency_strategies(self) -> None:
        mock_resp = ProviderResponse(
            content="Step 1: Evaluate cost.\nCONCLUSION: Start with a modular monolith.",
            model="gemini-2.5-flash",
            provider="gemini",
            total_tokens=120,
        )
        agent = _MOD.create_agent()
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute({"task": "Monolith vs microservices?", "strategy": "chain_of_thought"})
            sc_res = agent.execute({"task": "Verify caching tier", "strategy": "self_consistency"})
        self.assertTrue(res.success)
        self.assertIn("modular monolith", res.data["conclusion"].lower())
        self.assertTrue(sc_res.success)
        self.assertEqual(len(sc_res.data["alternatives"]), 3)
        self.assertEqual(get_agent_metrics("reasoning")["total_executions"], 2)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "Think", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "Slow", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(agent.execute({"task": "Fail", "max_retries": 0}).status, "failed")


if __name__ == "__main__":
    unittest.main()
