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

_MOD_PATH = _AGENTS_DIR / "code-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_code_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestCodeAgent(unittest.TestCase):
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

    def test_code_generation_extracts_fenced_block_and_persists(self) -> None:
        mock_resp = ProviderResponse(
            content="Here is the helper:\n```python\ndef add(a: int, b: int) -> int:\n    return a + b\n```",
            model="claude-3-5-sonnet",
            provider="anthropic",
            total_tokens=95,
            cost_usd=0.0005,
        )
        agent = _MOD.create_agent()
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute({"task": "Write typed add function", "data": {"language": "python"}})
        self.assertTrue(res.success)
        self.assertEqual(res.status, "completed")
        self.assertEqual(res.model_used, "claude-3-5-sonnet")
        self.assertIn("def add(a: int, b: int) -> int:", res.data["code"])
        self.assertGreaterEqual(len(res.logs), 3)
        self.assertEqual(get_agent_metrics("code")["total_executions"], 1)

    def test_review_debug_permissions_and_timeout(self) -> None:
        agent = _MOD.create_agent()
        denied = agent.execute({"task": "Write code", "caller_permissions": ["agent:execute"]})
        self.assertEqual(denied.status, "forbidden")

        mock_resp = ProviderResponse(content="Root cause: zero division.", model="gpt-4o-mini", provider="openai")
        with patch("shared.base.complete", return_value=mock_resp):
            dbg = agent.execute({"task": "1/0", "data": {"action": "debug", "error": "ZeroDivisionError"}})
        self.assertTrue(dbg.success)
        self.assertIn("zero division", dbg.data["debug"].lower())

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return mock_resp

        with patch("shared.base.complete", side_effect=slow):
            timeout_res = agent.execute({"task": "slow", "timeout_seconds": 0.1, "max_retries": 0})
        self.assertEqual(timeout_res.status, "timeout")

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "bad input", provider="openai", retryable=False),
        ):
            failed = agent.execute({"task": "fail", "max_retries": 0})
        self.assertEqual(failed.status, "failed")


if __name__ == "__main__":
    unittest.main()
