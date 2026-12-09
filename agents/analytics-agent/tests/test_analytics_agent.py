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

_MOD_PATH = _AGENTS_DIR / "analytics-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_analytics_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestAnalyticsAgent(unittest.TestCase):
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

    def test_execute_success_with_anomalies_and_persistence(self) -> None:
        mock_resp = ProviderResponse(
            content="Revenue rose cleanly while index 5 is a clear statistical spike.",
            model="gemini-2.5-flash",
            provider="gemini",
            total_tokens=142,
            cost_usd=0.0004,
        )
        agent = _MOD.create_agent()
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute(
                {
                    "task": "Analyze weekly active signups",
                    "data": {"label": "signups", "series": [100, 102, 98, 101, 99, 450]},
                }
            )
        self.assertTrue(res.success)
        self.assertEqual(res.status, "completed")
        self.assertEqual(res.model_used, "gemini-2.5-flash")
        self.assertEqual(res.provider_used, "gemini")
        self.assertIsNotNone(res.data.get("anomalies"))
        self.assertGreaterEqual(len(res.data["anomalies"]["anomalies"]), 1)
        self.assertGreaterEqual(len(res.logs), 3)

        metrics = get_agent_metrics("analytics")
        self.assertEqual(metrics["total_executions"], 1)
        self.assertEqual(metrics["by_agent"][0]["success_runs"], 1)

    def test_permission_denied_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        denied = agent.execute({"task": "Analyze KPIs", "caller_permissions": ["read:only"]})
        self.assertFalse(denied.success)
        self.assertEqual(denied.status, "forbidden")

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "invalid prompt", provider="gemini", retryable=False),
        ):
            failed = agent.execute({"task": "Analyze KPIs", "max_retries": 0})
        self.assertFalse(failed.success)
        self.assertEqual(failed.status, "failed")

    def test_timeout_isolation(self) -> None:
        agent = _MOD.create_agent()

        def slow_complete(*_args, **_kwargs):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow_complete):
            res = agent.execute({"task": "Slow query", "timeout_seconds": 0.1, "max_retries": 0})
        self.assertFalse(res.success)
        self.assertEqual(res.status, "timeout")


if __name__ == "__main__":
    unittest.main()
