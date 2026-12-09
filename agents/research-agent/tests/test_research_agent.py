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

_MOD_PATH = _AGENTS_DIR / "research-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_research_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestResearchAgent(unittest.TestCase):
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

    def test_multi_source_synthesis_and_follow_ups(self) -> None:
        responses = [
            ProviderResponse(
                content="LoRaWAN enables low-power rural telemetry [Source 1] and lowers cost per node [Source 2].",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=130,
            ),
            ProviderResponse(
                content="1. What battery chemistry performs best above 45C?\n2. How does soil salinity affect capacitive probes?",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=45,
            ),
        ]
        agent = _MOD.create_agent()
        with patch("shared.base.complete", side_effect=responses):
            res = agent.execute(
                {
                    "task": "Smart drip irrigation telemetry",
                    "documents": ["LoRaWAN offers 10km range.", "Capacitive sensors reduce corrosion."],
                    "data": {"depth": "deep"},
                }
            )
        self.assertTrue(res.success)
        self.assertEqual(res.data["source_count"], 2)
        self.assertEqual(res.data["depth"], "deep")
        self.assertEqual(len(res.data["follow_ups"]), 2)
        self.assertEqual(res.tokens_used, 175)
        self.assertEqual(get_agent_metrics("research")["total_executions"], 1)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "Research", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "Research", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(agent.execute({"task": "Research", "max_retries": 0}).status, "failed")


if __name__ == "__main__":
    unittest.main()
