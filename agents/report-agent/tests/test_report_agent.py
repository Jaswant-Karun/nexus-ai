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

_MOD_PATH = _AGENTS_DIR / "report-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_report_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestReportAgent(unittest.TestCase):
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

    def test_generate_markdown_report_and_extract_insights(self) -> None:
        md = "## Executive Summary\nPlatform reliability reached **99.95%**.\n## Recommendations\n- Automate load checks."
        mock_resp = ProviderResponse(content=md, model="gemini-2.5-flash", provider="gemini", total_tokens=150)
        agent = _MOD.create_agent()
        with patch("shared.base.complete", return_value=mock_resp):
            res = agent.execute({"task": "Q4 Readiness Report", "data": {"uptime": "99.95%"}})
        self.assertTrue(res.success)
        self.assertGreater(res.data["word_count"], 5)
        self.assertIn("Executive Summary", res.answer)
        self.assertGreaterEqual(len(res.logs), 3)

        ins_resp = ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=40)
        with patch("shared.base.complete_json", return_value=({"insights": ["High uptime"], "summary": "Stable"}, ins_resp)):
            ins = agent.extract_insights({"uptime": "99.95%"})
        self.assertEqual(ins["insights"], ["High uptime"])
        self.assertEqual(get_agent_metrics("report")["total_executions"], 1)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "Report", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ProviderResponse(content="late", model="gemini-2.5-flash", provider="gemini")

        with patch("shared.base.complete", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "Report", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(agent.execute({"task": "Report", "max_retries": 0}).status, "failed")


if __name__ == "__main__":
    unittest.main()
