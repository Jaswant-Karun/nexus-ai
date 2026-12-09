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

_MOD_PATH = _AGENTS_DIR / "planner-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_planner_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestPlannerAgent(unittest.TestCase):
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

    def test_plan_respects_max_steps_and_formats_dag(self) -> None:
        plan_json = {
            "plan_id": "plan_001",
            "goal": "Deploy smart irrigation telemetry",
            "strategy": "DAG",
            "reasoning": "Research hardware first then design workflow.",
            "subtasks": [
                {"id": "t1", "title": "Hardware research", "description": "Compare LoRa sensors", "agent_role": "research", "depends_on": []},
                {"id": "t2", "title": "Cost validation", "description": "Validate budget", "agent_role": "validator", "depends_on": ["t1"]},
                {"id": "t3", "title": "Extra step", "description": "Should be truncated by max_steps", "agent_role": "report", "depends_on": ["t2"]},
            ],
            "execution_order": ["t1", "t2", "t3"],
        }
        mock_resp = ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=160)
        agent = _MOD.create_agent()
        with patch("shared.base.complete_json", return_value=(plan_json, mock_resp)):
            res = agent.execute({"task": "Build low-cost smart irrigation", "max_steps": 2})
        self.assertTrue(res.success)
        self.assertEqual(len(res.data["subtasks"]), 2)
        self.assertIn("Execution Plan:", res.answer)
        self.assertGreaterEqual(len(res.logs), 3)
        self.assertEqual(get_agent_metrics("planner")["total_executions"], 1)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "Plan", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ({}, ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini"))

        with patch("shared.base.complete_json", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "Plan", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete_json",
            side_effect=ProviderError(400, "invalid JSON", provider="gemini", retryable=False),
        ):
            self.assertEqual(agent.execute({"task": "Plan", "max_retries": 0}).status, "failed")


if __name__ == "__main__":
    unittest.main()
