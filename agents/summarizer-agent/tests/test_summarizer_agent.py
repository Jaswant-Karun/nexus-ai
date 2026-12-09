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

_MOD_PATH = _AGENTS_DIR / "summarizer-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_summarizer_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestSummarizerAgent(unittest.TestCase):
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

    def test_bullet_summary_keywords_and_compression(self) -> None:
        responses = [
            ProviderResponse(
                content="1. Unified gateway handles routing.\n2. SQLite persists runs.",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=90,
            ),
            ProviderResponse(
                content="gateway, routing, persistence, sqlite",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=20,
            ),
        ]
        long_text = " ".join(["architecture telemetry pipeline"] * 30)
        agent = _MOD.create_agent()
        with patch("shared.base.complete", side_effect=responses):
            res = agent.execute({"task": long_text, "strategy": "bullet", "data": {"max_words": 50}})
        self.assertTrue(res.success)
        self.assertEqual(res.data["keywords"], ["gateway", "routing", "persistence", "sqlite"])
        self.assertGreater(res.data["compression"], 0.0)
        self.assertEqual(get_agent_metrics("summarizer")["total_executions"], 1)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "text", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "some text to summarize", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(
                agent.execute({"task": "some text", "max_retries": 0}).status,
                "failed",
            )


if __name__ == "__main__":
    unittest.main()
