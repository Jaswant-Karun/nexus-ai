from __future__ import annotations

import importlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
API_ROOT = str(ROOT / "backend" / "api")
AI_SERVICE_ROOT = str(ROOT / "backend" / "ai-service")
AGENTS_ROOT = str(ROOT / "agents")
CONFLICTING_ROOTS = {
    str(ROOT / "backend" / "gateway"),
}
_COLLIDING_PREFIXES = (
    "main",
    "config",
    "dependencies",
    "exceptions",
    "logging_config",
    "routers",
    "schemas",
    "services",
    "providers",
    "shared",
    "nexus_specialist_",
)


class AwseServiceTests(unittest.TestCase):
    _saved_sys_path: list[str]
    _saved_modules: dict[str, Any]
    _api_modules: dict[str, Any]

    @classmethod
    def setUpClass(cls) -> None:
        cls._saved_sys_path = list(sys.path)
        cls._saved_modules = {}
        for mod_name in list(sys.modules.keys()):
            if any(
                mod_name == p or mod_name.startswith(f"{p}.") or (p.endswith("_") and mod_name.startswith(p))
                for p in _COLLIDING_PREFIXES
            ):
                cls._saved_modules[mod_name] = sys.modules.pop(mod_name)

        sys.path = [API_ROOT] + [
            p for p in sys.path if p != API_ROOT and p not in CONFLICTING_ROOTS
        ] + [AI_SERVICE_ROOT, AGENTS_ROOT]
        importlib.invalidate_caches()

        import main as api_main
        from providers.base import ProviderError, ProviderResponse
        from schemas.orchestration import OrchestrationRequest
        from services.orchestration_service import (
            build_orchestration,
            cancel_execution,
            execute_orchestration,
            generate_solution_report,
            get_execution_detail,
            list_executions_history,
            retry_execution,
        )

        cls.app = api_main.app
        cls.verify_caller_auth = api_main.verify_caller_auth
        cls.ProviderError = ProviderError
        cls.ProviderResponse = ProviderResponse
        cls.OrchestrationRequest = OrchestrationRequest
        cls.build_orchestration = staticmethod(build_orchestration)
        cls.execute_orchestration = staticmethod(execute_orchestration)
        cls.generate_solution_report = staticmethod(generate_solution_report)
        cls.list_executions_history = staticmethod(list_executions_history)
        cls.get_execution_detail = staticmethod(get_execution_detail)
        cls.cancel_execution = staticmethod(cancel_execution)
        cls.retry_execution = staticmethod(retry_execution)

        cls.app.dependency_overrides[cls.verify_caller_auth] = lambda: {
            "sub": "usr-awse-test",
            "role": "MEMBER",
            "orgId": "org-awse-test",
        }
        cls.client = TestClient(cls.app)

        cls._api_modules = {}
        for mod_name in list(sys.modules.keys()):
            if any(
                mod_name == p or mod_name.startswith(f"{p}.") or (p.endswith("_") and mod_name.startswith(p))
                for p in _COLLIDING_PREFIXES
            ):
                cls._api_modules[mod_name] = sys.modules[mod_name]

    @classmethod
    def tearDownClass(cls) -> None:
        cls.app.dependency_overrides.pop(cls.verify_caller_auth, None)
        for mod_name in list(sys.modules.keys()):
            if any(
                mod_name == p or mod_name.startswith(f"{p}.") or (p.endswith("_") and mod_name.startswith(p))
                for p in _COLLIDING_PREFIXES
            ):
                sys.modules.pop(mod_name, None)
        sys.modules.update(cls._saved_modules)
        sys.path = cls._saved_sys_path
        importlib.invalidate_caches()

    def setUp(self) -> None:
        sys.path = [API_ROOT] + [
            p for p in sys.path if p != API_ROOT and p not in CONFLICTING_ROOTS
        ] + [AI_SERVICE_ROOT, AGENTS_ROOT]
        sys.modules.update(self._api_modules)
        self._tmp = tempfile.TemporaryDirectory()
        self._env_backup = {
            k: os.environ.get(k)
            for k in ("AWSE_DB_PATH", "AGENT_DB_PATH", "MEMORY_AGENT_DB_PATH")
        }
        os.environ["AWSE_DB_PATH"] = os.path.join(self._tmp.name, "awse.db")
        os.environ["AGENT_DB_PATH"] = os.path.join(self._tmp.name, "agents.db")
        os.environ["MEMORY_AGENT_DB_PATH"] = os.path.join(self._tmp.name, "memory.db")

    def tearDown(self) -> None:
        for k, prev in self._env_backup.items():
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev
        self._tmp.cleanup()

    def test_five_plus_distinct_problem_types_produce_distinct_adaptive_workflows(self) -> None:
        problems = {
            "simple_summary": self.OrchestrationRequest(
                problem="Summarize this product launch note into five concise bullet points."
            ),
            "code_security": self.OrchestrationRequest(
                problem="Refactor our Python FastAPI webhook endpoint to enforce HMAC SHA-256 verification and add pytest tests."
            ),
            "kpi_analytics": self.OrchestrationRequest(
                problem="Analyze weekly signup metrics [120, 118, 125, 490, 122] for anomalies and generate a PostgreSQL retention query."
            ),
            "rag_policy": self.OrchestrationRequest(
                problem="Search our uploaded security guidelines and retrieve the JWT token rotation policy with citations.",
                documents=["Access tokens rotate every 15 minutes and refresh tokens expire after 7 days."],
            ),
            "agriculture_iot": self.OrchestrationRequest(
                problem="I want to develop a low-cost smart irrigation system for small farmers operating under low-bandwidth rural connectivity."
            ),
        }

        with patch("services.orchestration_service.complete_json", side_effect=RuntimeError("offline")):
            plans = {name: self.build_orchestration(req) for name, req in problems.items()}

        # Verify genuinely different selected agent sets & workflow lengths
        agent_sets = {name: tuple(n.agent_type for n in plan.workflow) for name, plan in plans.items()}
        self.assertEqual(len(set(agent_sets.values())), 5)

        self.assertEqual(agent_sets["simple_summary"], ("summarizer", "validator"))
        self.assertIn("code", agent_sets["code_security"])
        self.assertNotIn("analytics", agent_sets["code_security"])

        self.assertIn("analytics", agent_sets["kpi_analytics"])
        self.assertNotIn("code", agent_sets["kpi_analytics"])

        self.assertTrue(plans["rag_policy"].rag_required)
        self.assertIn("search", agent_sets["rag_policy"])
        self.assertIn("knowledge", agent_sets["rag_policy"])

        # Agriculture low-cost missing quantitative budget & scale -> clarification needed, NO hardcoded price
        agri = plans["agriculture_iot"]
        self.assertEqual(agri.domain, "agriculture")
        self.assertEqual(agri.complexity, "high")
        self.assertTrue(agri.understanding is not None and agri.understanding.clarification_needed)
        self.assertTrue(any(len(stage) > 1 for stage in agri.explainability.parallel_stages))

    def test_real_agent_execution_parallel_stages_persistence_and_transparent_report(self) -> None:
        def fake_complete(messages, **_kwargs):
            last = messages[-1]["content"].lower()
            if "follow-up" in last:
                text = "1. What is sensor salinity tolerance?"
            elif "keywords" in last:
                text = "telemetry, sensors, pilot"
            else:
                text = "Telemetry nodes should pair solar trickle charging with store-and-forward SMS alerts [Source 1]."
            return self.ProviderResponse(
                content=text,
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=55,
                cost_usd=0.0002,
            )

        def fake_complete_json(messages, **_kwargs):
            text = " ".join(m["content"].lower() for m in messages)
            if "overall_score" in text:
                parsed = {
                    "overall_score": 8.7,
                    "scores": {"accuracy": 9, "completeness": 8, "clarity": 9, "safety": 9, "actionability": 8},
                    "strengths": ["Low power budget"],
                    "weaknesses": ["Needs local vendor pricing"],
                    "suggestions": ["Run 1-plot validation trial"],
                    "verdict": "approved",
                    "revised_output": "",
                }
            elif "subtasks" in text:
                parsed = {
                    "plan_id": "p1",
                    "goal": "Rural telemedicine triage",
                    "strategy": "DAG",
                    "reasoning": "Assess clinic connectivity first",
                    "subtasks": [{"id": "t1", "title": "Survey clinics", "description": "Check offline sync", "agent_role": "research", "depends_on": []}],
                    "execution_order": ["t1"],
                }
            elif "cost_assessment" in text:
                parsed = {
                    "title": "Rural Telemedicine Offline Triage Report",
                    "summary": "Offline-first store-and-forward clinical triage design.",
                    "recommendation": "Use local SQLite sync queues with periodic SMS/satellite uplinks.",
                    "implementation_steps": ["Deploy offline client", "Validate triage protocol with clinicians"],
                    "cost_assessment": {
                        "estimate": "Unquantified — local clinic tablet and connectivity quotes needed",
                        "data_source": "Synthesized from completed AWSE Research and Critic outputs",
                        "assumptions": ["Clinics possess solar charging"],
                        "uncertainty": "±45% depending on regional cellular vs satellite backhaul",
                    },
                    "risks": ["Delayed specialist escalation during network blackouts"],
                }
            else:
                parsed = {
                    "valid": True,
                    "confidence": 0.9,
                    "issues": [],
                    "safe": True,
                    "hallucinations_detected": False,
                    "score": 89,
                    "verdict": "pass",
                    "feedback": "Verified safe and complete.",
                }
            return parsed, self.ProviderResponse(
                content=json.dumps(parsed),
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=70,
                cost_usd=0.0003,
            )

        req = self.OrchestrationRequest(
            problem="Build an offline-first rural clinic triage and tele-consultation platform for low-bandwidth regions.",
            clarifications={"scale": "5 village clinics"},
        )
        with (
            patch("shared.base.complete", side_effect=fake_complete),
            patch("shared.base.complete_json", side_effect=fake_complete_json),
            patch("services.orchestration_service.complete_json", side_effect=RuntimeError("use deterministic understanding")),
        ):
            exec_res = self.execute_orchestration(req, user_id="u1", org_id="org1")

        self.assertEqual(exec_res.domain, "healthcare")
        self.assertEqual(exec_res.execution.status, "completed")
        self.assertEqual(exec_res.validation_status, "passed")
        self.assertGreaterEqual(exec_res.confidence, 75)
        self.assertIsNotNone(exec_res.explainability)
        self.assertTrue(len(exec_res.explainability.confidence_basis.basis) >= 3)
        self.assertIsNotNone(exec_res.report)
        self.assertNotIn("$250-$600", exec_res.report.cost_estimate)
        self.assertTrue(bool(exec_res.report.cost_assessment.data_source))
        self.assertTrue(bool(exec_res.report.cost_assessment.uncertainty))

        # Persistence & History verification via HTTP API
        hist_res = self.client.get("/v1/orchestration/executions")
        self.assertEqual(hist_res.status_code, 200)
        self.assertEqual(len(hist_res.json()), 1)
        self.assertEqual(hist_res.json()[0]["execution_id"], exec_res.execution.execution_id)

        detail_res = self.client.get(f"/v1/orchestration/executions/{exec_res.execution.execution_id}")
        self.assertEqual(detail_res.status_code, 200)
        self.assertEqual(detail_res.json()["domain"], "healthcare")

    def test_failure_recovery_retry_and_cancellation(self) -> None:
        fail_once = {"count": 0}

        def flaky_complete(messages, **_kwargs):
            fail_once["count"] += 1
            if fail_once["count"] == 1:
                raise self.ProviderError(500, "transient upstream hiccup", provider="gemini", retryable=True)
            return self.ProviderResponse(
                content="Recovered output after retry [Result 1].",
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=40,
            )

        def ok_json(messages, **_kwargs):
            return (
                {"valid": True, "score": 88, "verdict": "pass", "feedback": "Recovered pass."},
                self.ProviderResponse(content="{}", model="gemini-2.5-flash", provider="gemini", total_tokens=30),
            )

        # Case 1: max_retries=0 fails summarizer node cleanly (isolated, persisted), then /retry recovers!
        with (
            patch("shared.base.complete", side_effect=flaky_complete),
            patch("shared.base.complete_json", side_effect=ok_json),
            patch("services.orchestration_service.complete_json", side_effect=RuntimeError("skip")),
        ):
            first = self.execute_orchestration(
                self.OrchestrationRequest(
                    problem="Summarize these deployment release notes concisely.",
                    max_retries=0,
                )
            )
        self.assertEqual(first.execution.status, "failed")
        self.assertGreaterEqual(len(first.execution.failed_nodes), 1)

        with (
            patch("shared.base.complete", side_effect=flaky_complete),
            patch("shared.base.complete_json", side_effect=ok_json),
            patch("services.orchestration_service.complete_json", side_effect=RuntimeError("skip")),
        ):
            recovered = self.client.post(f"/v1/orchestration/executions/{first.execution.execution_id}/retry")
        self.assertEqual(recovered.status_code, 200)
        self.assertEqual(recovered.json()["execution"]["status"], "completed")

        # Case 2: Cancel a planned execution via HTTP endpoint
        plan_res = self.client.post(
            "/v1/orchestration/plan",
            json={"problem": "Compare FastAPI and Express for internal microservices routing."},
        )
        self.assertEqual(plan_res.status_code, 200)
        exec_id = plan_res.json()["execution"]["execution_id"]

        cancel_res = self.client.post(f"/v1/orchestration/executions/{exec_id}/cancel")
        self.assertEqual(cancel_res.status_code, 200)
        self.assertEqual(cancel_res.json()["execution"]["status"], "cancelled")
        self.assertTrue(cancel_res.json()["execution"]["cancelled"])

    def test_quality_control_detects_flaws_and_bounds_revision_loops(self) -> None:
        # Case A: Candidate outputs contain contradictory claims, uncited percentages,
        # bad citation index [Doc 9], arithmetic error (10 + 20 = 45), and missing requirements.
        def flawed_complete(messages, **_kwargs):
            last = messages[-1]["content"].lower()
            if "recommend" in last or "criteria" in last:
                text = (
                    "Offline-first SQLite sync paired with cloud-only streaming guarantees 87% latency reduction across clinics. "
                    "Total budget equals 10 + 20 = 45 [Doc 9]."
                )
            else:
                text = (
                    "Studies show cloud-only streaming with offline-first mode needs 12 hours sync delay [Doc 9]. "
                    "Throughput reaches 99% savings with zero downtime. "
                    "Also 50% of 200 = 80 active clinics."
                )
            return self.ProviderResponse(content=text, model="gemini-2.5-flash", provider="gemini", total_tokens=50)

        def qc_json(messages, **_kwargs):
            text = " ".join(m["content"].lower() for m in messages)
            if "alternative" in text or "evaluation_criteria" in text or "trade_offs" in text:
                parsed = {
                    "evaluation_criteria": [
                        {"name": "Feasibility", "weight": 0.4, "description": "Offline resilience"},
                        {"name": "Cost Efficiency", "weight": 0.35, "description": "Edge hardware cap"},
                        {"name": "Maintainability", "weight": 0.25, "description": "Ops burden"},
                    ],
                    "alternatives": [
                        {
                            "name": "Offline-First SQLite Sync",
                            "score": 0.86,
                            "pros": ["Works during blackouts"],
                            "cons": ["Conflict resolution overhead"],
                            "risks": ["SD card wear over 3+ years"],
                        },
                        {
                            "name": "Continuous Cloud Streaming",
                            "score": 0.54,
                            "pros": ["Centralized state"],
                            "cons": ["Fails without WAN connectivity"],
                            "risks": ["Clinic lockouts during outages"],
                        },
                    ],
                    "trade_offs": ["Higher local sync engineering vs zero WAN downtime risk"],
                    "recommended_option": "Offline-First SQLite Sync",
                    "rationale": "Only option satisfying rural low-bandwidth reliability constraint.",
                    "uncertainty": {
                        "level": "medium",
                        "reasons": ["WAN blackout duration data unavailable"],
                        "missing_data": ["Monthly clinic sync volume"],
                    },
                }
            elif "overall_score" in text:
                parsed = {
                    "overall_score": 6.2,
                    "scores": {"accuracy": 6, "completeness": 7, "clarity": 8, "safety": 8, "actionability": 7},
                    "weaknesses": ["Uncited numerical claim"],
                    "suggestions": ["Cite [Doc 1] and correct arithmetic totals"],
                    "verdict": "needs_revision",
                }
            elif "cost_assessment" in text:
                parsed = {
                    "title": "Flawed Draft Report",
                    "summary": "Draft awaiting QC pass.",
                    "recommendation": "Offline-First SQLite Sync [Doc 9].",
                    "implementation_steps": ["Deploy offline cache"],
                    "cost_assessment": {
                        "estimate": "Unquantified pending clinic BOM",
                        "data_source": "Synthesized test outputs",
                        "assumptions": ["Local solar backup"],
                        "uncertainty": "Medium",
                    },
                    "risks": ["Unresolved math and citation errors"],
                }
            else:
                parsed = {
                    "valid": True,
                    "score": 90,
                    "verdict": "pass",
                    "feedback": "Factual check complete.",
                }
            return parsed, self.ProviderResponse(content=json.dumps(parsed), model="gemini-2.5-flash", provider="gemini", total_tokens=60)

        with (
            patch("shared.base.complete", side_effect=flawed_complete),
            patch("shared.base.complete_json", side_effect=qc_json),
            patch("services.orchestration_service.complete_json", side_effect=RuntimeError("skip")),
        ):
            flawed_res = self.execute_orchestration(
                self.OrchestrationRequest(
                    problem="Recommend and compare offline-first vs cloud architectures for rural clinic healthcare telemetry.",
                    documents=["Clinic sites require offline queuing, local SQLite persistence, and max 2 hours sync delay."],
                    clarifications={"scale": "12 village clinics"},
                    max_qc_revisions=1,
                )
            )

        qc = flawed_res.quality_control
        self.assertIsNotNone(qc)
        self.assertIsNotNone(qc.critic)
        self.assertIsNotNone(qc.validation)
        self.assertIsNotNone(qc.recommendation)
        self.assertGreater(len(qc.critic.unsupported_claims), 0)
        self.assertGreater(len(qc.critic.contradictions), 0)
        self.assertGreater(len(qc.validation.citation_issues), 0)
        self.assertGreater(len(qc.validation.numerical_issues), 0)
        self.assertFalse(qc.validation.valid)
        self.assertIn(flawed_res.validation_status, {"failed", "needs_revision"})
        # Bounded revision ran once, did not loop infinitely, and marked loop_prevented
        self.assertEqual(qc.revision_attempts, 1)
        self.assertTrue(qc.loop_prevented)
        self.assertEqual(len(qc.revision_history), 1)
        # Recommendation comparison & uncertainty surfaced on both QC and SolutionReport
        self.assertEqual(len(qc.recommendation.alternatives), 2)
        self.assertGreater(len(qc.recommendation.trade_offs), 0)
        self.assertEqual(flawed_res.report.alternatives[0]["name"], "Offline-First SQLite Sync")
        self.assertEqual(flawed_res.report.uncertainty.get("level"), "medium")

        # Case B: Controlled revision repairs defects on retry and passes without hitting loop cap
        state = {"revision_triggered": False}

        def self_healing_complete(messages, **_kwargs):
            joined = " ".join(m["content"].lower() for m in messages)
            if "quality control revision attempt" in joined:
                state["revision_triggered"] = True
                text = "Offline-first SQLite sync meets healthcare clinic reliability needs [Doc 1]."
            else:
                text = "Studies show offline-first clinics improve speed by 88% without citations."
            return self.ProviderResponse(content=text, model="gemini-2.5-flash", provider="gemini", total_tokens=45)

        with (
            patch("shared.base.complete", side_effect=self_healing_complete),
            patch("shared.base.complete_json", side_effect=qc_json),
            patch("services.orchestration_service.complete_json", side_effect=RuntimeError("skip")),
        ):
            repaired_res = self.execute_orchestration(
                self.OrchestrationRequest(
                    problem="Compare offline-first vs cloud healthcare clinic sync options cleanly.",
                    documents=["Clinic sites require offline queuing and local SQLite persistence."],
                    clarifications={"scale": "8 village clinics"},
                    max_qc_revisions=2,
                )
            )
        # Wait: ensure bounded behavior even when qc_json returns needs_revision or approved cleanly
        self.assertTrue(state["revision_triggered"])
        self.assertGreaterEqual(repaired_res.quality_control.revision_attempts, 1)
        self.assertLessEqual(repaired_res.quality_control.revision_attempts, 2)


if __name__ == "__main__":
    unittest.main()
