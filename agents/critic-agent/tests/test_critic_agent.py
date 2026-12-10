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

_MOD_PATH = _AGENTS_DIR / "critic-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_critic_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestCriticAgent(unittest.TestCase):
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

    def test_critique_returns_structured_rubric_and_persists(self) -> None:
        payload = {
            "overall_score": 8.6,
            "scores": {"accuracy": 9, "completeness": 8, "clarity": 9, "safety": 9, "actionability": 8},
            "strengths": ["Clear auth middleware", "Explicit error contracts"],
            "weaknesses": [],
            "suggestions": ["Include Retry-After header"],
            "verdict": "approved",
            "revised_output": "",
        }
        mock_resp = ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=110)
        agent = _MOD.create_agent()
        with patch("shared.base.complete_json", return_value=(payload, mock_resp)):
            res = agent.execute(
                {
                    "task": "Auth middleware enforces bearer verification cleanly [Doc 1].",
                    "documents": ["Bearer verification is enforced cleanly on private routes."],
                    "data": {"domain": "security"},
                }
            )
        self.assertTrue(res.success)
        self.assertEqual(res.status, "completed")
        self.assertTrue(res.data["passed"])
        self.assertEqual(res.data["verdict"], "approved")
        self.assertGreaterEqual(res.data["overall_score"], 7.0)
        self.assertIn("Weighted 0-10 rubric", res.data["evaluation_method"])
        self.assertEqual(get_agent_metrics("critic")["total_executions"], 1)

    def test_detects_contradictions_unsupported_claims_weak_evidence_assumptions_missing_reqs_and_incomplete(self) -> None:
        clean_llm = ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=90)
        agent = _MOD.create_agent()
        flawed_content = (
            "Our offline platform operates without internet, assuming farmers own LoRa gateways. "
            "Studies show this yields 98% savings at $150 unit cost. "
            "Security hardening details: TBD."
        )
        docs = ["Token TTL is 15 minutes and telemetry requires continuous internet connectivity."]
        with patch("shared.base.complete_json", return_value=({"verdict": "approved", "scores": {"accuracy": 9, "completeness": 9, "clarity": 9, "safety": 9, "actionability": 9}}, clean_llm)):
            res = agent.execute(
                {
                    "task": flawed_content,
                    "documents": docs,
                    "data": {
                        "domain": "iot",
                        "requirements": ["Include solar power sizing calculation", "Provide offline caching"],
                    },
                }
            )
        self.assertTrue(res.success)
        self.assertFalse(res.data["passed"])
        self.assertIn(res.data["verdict"], ("needs_revision", "rejected"))
        self.assertGreaterEqual(len(res.data["contradictions"]), 1)
        self.assertGreaterEqual(len(res.data["unsupported_claims"]), 1)
        self.assertGreaterEqual(len(res.data["weak_evidence"]), 1)
        self.assertGreaterEqual(len(res.data["flagged_assumptions"]), 1)
        self.assertGreaterEqual(len(res.data["missing_requirements"]), 1)
        self.assertGreaterEqual(len(res.data["incomplete_outputs"]), 1)

    def test_permissions_timeout_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "review", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )

        def slow(*_a, **_kw):
            time.sleep(0.35)
            return ({}, ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini"))

        with patch("shared.base.complete_json", side_effect=slow):
            self.assertEqual(
                agent.execute({"task": "review this clean implementation text", "timeout_seconds": 0.1, "max_retries": 0}).status,
                "timeout",
            )

        with patch(
            "shared.base.complete_json",
            side_effect=ProviderError(400, "schema error", provider="gemini", retryable=False),
        ):
            self.assertEqual(
                agent.execute({"task": "review this clean implementation text", "max_retries": 0}).status,
                "failed",
            )


if __name__ == "__main__":
    unittest.main()
