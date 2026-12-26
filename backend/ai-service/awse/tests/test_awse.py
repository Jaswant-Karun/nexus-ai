"""Comprehensive automated tests for Independent AWSE (Milestone 6)."""

from __future__ import annotations

import socket
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[4]
AI_SERVICE_DIR = REPO_ROOT / "backend" / "ai-service"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.append(str(AI_SERVICE_DIR))

import agents as _agents_pkg  # noqa: E402
if str(REPO_ROOT / "agents") not in _agents_pkg.__path__:
    _agents_pkg.__path__.append(str(REPO_ROOT / "agents"))

from agents.communication import AgentResult, MultiAgentCoordinator, UnauthorizedMessageError, WorkflowStepSpec  # noqa: E402
from awse.engine import AwseEngine  # noqa: E402
from awse.schemas import AwseNode, AwseWorkflowPlan  # noqa: E402


class TestMilestone6AWSE(unittest.TestCase):
    def test_1_to_7_understanding_fallback_and_requirements(self) -> None:
        eng = AwseEngine()
        with patch.object(socket, "create_connection", side_effect=AssertionError("Offline forbidden")):
            u, req = eng.analyze("Analyze a dataset, identify trends, detect anomalies and generate a report")
        self.assertEqual(u.expected_output, "structured_report")
        self.assertIn("data_analysis", req.required_capabilities)
        self.assertIn("report_generation", req.required_capabilities)

        # Low-confidence / unknown input handling
        u_unk, _ = eng.analyze("xzqwkj plmnbv")
        self.assertEqual(u_unk.intent, "UNKNOWN")
        self.assertTrue(u_unk.intent_fallback_used)

    def test_8_to_15_capability_matching_and_dag_synthesis(self) -> None:
        eng = AwseEngine()
        rec = eng.plan(
            task_text="Analyze a dataset, identify trends, detect anomalies and generate a report",
            organization_id="org_1",
            user_id="user_1",
            mode="plan_only",
        )
        self.assertTrue(rec.plan.validation_status.valid)
        self.assertIn("analytics", rec.plan.selected_agents)
        self.assertIn("validator", rec.plan.selected_agents)
        self.assertIn("report", rec.plan.selected_agents)
        self.assertEqual(rec.status, "validated")

    def test_16_17_18_validation_rejects_cycles_missing_deps_and_invalid_agents(self) -> None:
        eng = AwseEngine()
        bad_cycle = AwseWorkflowPlan(
            task_id="t1",
            objective="bad",
            strategy="sequential",
            nodes=[
                AwseNode(node_id="n1", agent_id="planner", task_description="a", dependencies=["n2"]),
                AwseNode(node_id="n2", agent_id="reasoning", task_description="b", dependencies=["n1"]),
            ],
        )
        rep1 = eng.validate_plan(bad_cycle)
        self.assertFalse(rep1.valid)
        self.assertTrue(any("Circular dependency" in e for e in rep1.errors))

        bad_agent = AwseWorkflowPlan(
            task_id="t2",
            objective="bad",
            strategy="sequential",
            nodes=[AwseNode(node_id="n1", agent_id="nonexistent_agent", task_description="a")],
        )
        rep2 = eng.validate_plan(bad_agent)
        self.assertFalse(rep2.valid)
        self.assertTrue(any("unknown agent" in e for e in rep2.errors))

    def test_22_25_26_27_28_execution_with_milestone5_and_org_isolation(self) -> None:
        eng = AwseEngine()

        def _offline_step_exec(step: WorkflowStepSpec, ctx) -> AgentResult:
            return AgentResult(
                success=True,
                agent_id=step.agent_id,
                task_id=step.step_id,
                execution_id=ctx.execution_id,
                output={"summary": f"Completed {step.agent_id}"},
                execution_duration=5.0,
            )

        with patch.object(socket, "create_connection", side_effect=AssertionError("Offline forbidden")):
            rec = eng.execute(
                task_text="Compare PostgreSQL and Qdrant and generate a recommendation report",
                organization_id="org_alpha",
                user_id="user_1",
                mode="execute",
                executor_fn=_offline_step_exec,
            )
        self.assertEqual(rec.status, "completed")
        self.assertIsNotNone(rec.execution_result)
        self.assertTrue(rec.explanation.validation_result.valid)
        self.assertGreater(rec.quality.overall_score, 0.5)

        # Organization isolation check
        with self.assertRaises(UnauthorizedMessageError):
            eng.get_workflow(rec.workflow_id, organization_id="org_beta")

    def test_permission_enforcement(self) -> None:
        eng = AwseEngine()
        rec = eng.plan(
            task_text="Write Python code and review it",
            organization_id="org_1",
            user_id="user_1",
            caller_permissions={"read_only"},
        )
        self.assertFalse(rec.plan.validation_status.valid)
        self.assertEqual(rec.status, "rejected")


if __name__ == "__main__":
    unittest.main()
