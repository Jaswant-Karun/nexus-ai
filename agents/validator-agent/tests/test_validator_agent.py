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

_MOD_PATH = _AGENTS_DIR / "validator-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_validator_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestValidatorAgent(unittest.TestCase):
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

    def test_deterministic_schema_failure_and_llm_validation(self) -> None:
        agent = _MOD.create_agent()
        bad_schema = agent.execute(
            {"task": '{"only_a": 1}', "data": {"schema": {"required": ["only_a", "missing_b"]}}}
        )
        self.assertTrue(bad_schema.success)
        self.assertFalse(bad_schema.data["valid"])
        self.assertEqual(bad_schema.data["verdict"], "fail")

        llm_payload = {
            "valid": True,
            "confidence": 0.94,
            "issues": [],
            "safe": True,
            "hallucinations_detected": False,
            "score": 92,
            "verdict": "pass",
            "feedback": "Verified accurate and schema compliant.",
        }
        mock_resp = ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=80)
        with patch("shared.base.complete_json", return_value=(llm_payload, mock_resp)):
            ok_res = agent.execute(
                {"task": '{"only_a": 1, "missing_b": 2}', "data": {"schema": {"required": ["only_a", "missing_b"]}}}
            )
        self.assertTrue(ok_res.success)
        self.assertTrue(ok_res.data["passed"])
        self.assertEqual(ok_res.data["score"], 92)
        self.assertEqual(get_agent_metrics("validator")["total_executions"], 2)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "check", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ({}, ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini"))

        with patch("shared.base.complete_json", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "check", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete_json",
            side_effect=ProviderError(400, "err", provider="gemini", retryable=False),
        ):
            self.assertEqual(agent.execute({"task": "check", "max_retries": 0}).status, "failed")


if __name__ == "__main__":
    unittest.main()
