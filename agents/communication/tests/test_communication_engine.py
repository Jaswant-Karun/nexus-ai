"""Comprehensive test & benchmark suite for NEXUS Internal Agent Communication Engine (Milestone 5)."""

from __future__ import annotations

import socket
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from agents.communication import (  # noqa: E402
    AgentResult,
    CircularDependencyError,
    CollaborationLimitError,
    InternalEventBus,
    InternalMessage,
    InternalTaskQueue,
    MessageType,
    MultiAgentCoordinator,
    SharedContextStore,
    SharedWorkflowContext,
    StateConflictError,
    UnauthorizedMessageError,
    WorkflowStepSpec,
    deserialize_message,
    redact_dict,
    serialize_message,
    verify_message_permissions,
)


class TestMilestone5CommunicationEngine(unittest.TestCase):
    def test_1_2_message_validation_serialization_and_redaction(self) -> None:
        msg = InternalMessage(
            workflow_id="wf_1",
            execution_id="exec_1",
            sender_agent="planner",
            receiver_agent="research",
            message_type=MessageType.TASK_REQUEST,
            payload={"goal": "clinic", "api_key": "secret-123"},
        )
        raw = serialize_message(msg)
        restored = deserialize_message(raw)
        self.assertEqual(restored.message_id, msg.message_id)
        self.assertEqual(redact_dict(restored.payload)["api_key"], "[REDACTED]")

        with self.assertRaises(Exception):
            InternalMessage(
                sender_agent="planner",
                receiver_agent="research",
                message_type=MessageType.TASK_REQUEST,
                payload={"bad": object()},
            )

    def test_3_4_5_event_bus_pub_sub_dedup_and_isolation(self) -> None:
        bus = InternalEventBus(max_history=100)
        received: list[str] = []
        bus.subscribe("research", lambda m: received.append(m.message_id))
        bus.subscribe("research", lambda _m: (_ for _ in ()).throw(RuntimeError("boom")))

        msg = InternalMessage(
            workflow_id="wf_bus",
            sender_agent="planner",
            receiver_agent="research",
            message_type=MessageType.TASK_REQUEST,
            payload={"q": "test"},
        )
        self.assertTrue(bus.publish(msg))
        self.assertFalse(bus.publish(msg))  # duplicate prevented
        self.assertEqual(received, [msg.message_id])
        self.assertEqual(len(bus.get_dead_letters()), 1)
        self.assertEqual(len(bus.get_history(workflow_id="wf_bus")), 1)
        bus.shutdown()

    def test_6_7_8_agent_registry_and_discovery(self) -> None:
        coord = MultiAgentCoordinator()
        agents = coord.discover_agents()
        self.assertGreaterEqual(len(agents), 13)
        with self.assertRaises(ValueError):
            coord.register_agent("planner")

    def test_9_10_11_12_13_14_sequential_parallel_conditional_and_cycles(self) -> None:
        coord = MultiAgentCoordinator()

        def _fake_exec(step: WorkflowStepSpec, ctx: SharedWorkflowContext) -> AgentResult:
            time.sleep(0.03)
            return AgentResult(
                success=True,
                agent_id=step.agent_id,
                task_id=step.step_id,
                execution_id=ctx.execution_id,
                output={"ok": True, "step": step.step_id},
                execution_duration=30.0,
            )

        steps = [
            WorkflowStepSpec(step_id="s1", agent_id="planner", task="plan"),
            WorkflowStepSpec(step_id="s2", agent_id="research", task="research", depends_on=["s1"]),
            WorkflowStepSpec(step_id="s3", agent_id="knowledge", task="knowledge", depends_on=["s1"]),
            WorkflowStepSpec(
                step_id="s4",
                agent_id="validator",
                task="validate",
                depends_on=["s2", "s3"],
                condition=lambda res: res["s2"].success and res["s3"].success,
            ),
            WorkflowStepSpec(
                step_id="s5",
                agent_id="critic",
                task="never",
                depends_on=["s4"],
                condition=lambda _res: False,
            ),
        ]

        with patch.object(socket, "create_connection", side_effect=AssertionError("Offline forbidden")):
            par_out = coord.execute_workflow(
                workflow_id="wf_par",
                organization_id="org_1",
                user_id="user_1",
                user_problem="Test parallel + conditional",
                steps=steps,
                strategy="hybrid",
                executor_fn=_fake_exec,
            )
        self.assertEqual(par_out["waves"], [["s1"], ["s2", "s3"], ["s4"], ["s5"]])
        self.assertTrue(par_out["results"]["s4"]["success"])
        self.assertTrue(par_out["results"]["s5"]["output"]["skipped"])

        with self.assertRaises(CircularDependencyError):
            coord.validate_dag([
                WorkflowStepSpec(step_id="a", agent_id="planner", task="a", depends_on=["b"]),
                WorkflowStepSpec(step_id="b", agent_id="research", task="b", depends_on=["a"]),
            ])

    def test_15_16_17_task_queue_retry_cancel_and_timeout(self) -> None:
        q = InternalTaskQueue(max_workers=2, max_queue_size=10)
        attempts = {"n": 0}

        def _flaky():
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise RuntimeError("transient")
            return "recovered"

        qt = q.submit(_flaky, max_retries=1, timeout_s=2.0)
        done = q.execute_task(qt.task_id)
        self.assertEqual(done.state, "COMPLETED")
        self.assertEqual(done.result, "recovered")

        qt_cancel = q.submit(lambda: "x")
        self.assertTrue(q.cancel(qt_cancel.task_id))
        self.assertEqual(q.execute_task(qt_cancel.task_id).state, "CANCELLED")

        qt_to = q.submit(lambda: time.sleep(0.3), max_retries=0, timeout_s=0.05)
        self.assertEqual(q.execute_task(qt_to.task_id).state, "FAILED")
        q.shutdown()

    def test_19_20_21_22_shared_state_recovery_and_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            store1 = SharedContextStore(persist_dir=Path(tmp))
            ctx = store1.create(
                SharedWorkflowContext(
                    workflow_id="wf_rec",
                    execution_id="exec_rec",
                    organization_id="org_a",
                    user_id="user_a",
                    user_problem="Recover me",
                )
            )
            updated = store1.update("exec_rec", expected_version=1, organization_id="org_a", patch={"selected_agents": ["planner"]})
            self.assertEqual(updated.version, 2)

            with self.assertRaises(StateConflictError):
                store1.update("exec_rec", expected_version=1, organization_id="org_a", patch={})

            with self.assertRaises(UnauthorizedMessageError):
                store1.get("exec_rec", organization_id="org_b")

            # Simulate restart
            store2 = SharedContextStore(persist_dir=Path(tmp))
            recovered = store2.get("exec_rec", organization_id="org_a")
            self.assertIsNotNone(recovered)
            assert recovered is not None
            self.assertEqual(recovered.selected_agents, ["planner"])

    def test_collaboration_depth_and_permissions(self) -> None:
        coord = MultiAgentCoordinator(max_collaboration_depth=2)
        with self.assertRaises(CollaborationLimitError):
            coord.collaborate(
                sender_agent="planner",
                receiver_agent="research",
                message_type=MessageType.DATA_REQUEST,
                payload={"q": "x"},
                workflow_id="wf_1",
                execution_id="ex_1",
                correlation_id="c_1",
                organization_id="org_1",
                depth=3,
            )

        msg = InternalMessage(
            sender_agent="unknown_rogue",
            receiver_agent="research",
            message_type=MessageType.TASK_REQUEST,
        )
        with self.assertRaises(UnauthorizedMessageError):
            verify_message_permissions(
                msg,
                registered_agents={"planner", "research"},
                caller_org_id="org_1",
                workflow_org_id="org_1",
            )

    def test_agent_result_retry_exhaustion_non_retryable_and_cancel(self) -> None:
        q = InternalTaskQueue(max_workers=2, max_queue_size=16)

        # 1. AgentResult(success=False) retries and succeeds
        c_ok = {"n": 0}
        def _fail_then_ok():
            c_ok["n"] += 1
            if c_ok["n"] == 1:
                return AgentResult(success=False, agent_id="reasoning", task_id="s1", execution_id="e1", errors=["transient"])
            return AgentResult(success=True, agent_id="reasoning", task_id="s1", execution_id="e1", output={"ok": True})
        t_ok = q.submit(_fail_then_ok, max_retries=2)
        d_ok = q.execute_task(t_ok.task_id)
        self.assertEqual(d_ok.state, "COMPLETED")
        self.assertEqual(d_ok.retries, 1)
        self.assertEqual(c_ok["n"], 2)

        # 2. Retry exhaustion
        c_ex = {"n": 0}
        def _always_fail():
            c_ex["n"] += 1
            return AgentResult(success=False, agent_id="reasoning", task_id="s2", execution_id="e1", errors=["still_failing"])
        t_ex = q.submit(_always_fail, max_retries=2)
        d_ex = q.execute_task(t_ex.task_id)
        self.assertEqual(d_ex.state, "FAILED")
        self.assertEqual(d_ex.retries, 2)
        self.assertEqual(c_ex["n"], 3)

        # 3. Non-retryable failure stops immediately
        c_nr = {"n": 0}
        def _non_retryable():
            c_nr["n"] += 1
            return AgentResult(success=False, agent_id="reasoning", task_id="s3", execution_id="e1", errors=["bad_input"], metadata={"retryable": False})
        t_nr = q.submit(_non_retryable, max_retries=3)
        d_nr = q.execute_task(t_nr.task_id)
        self.assertEqual(d_nr.state, "FAILED")
        self.assertEqual(d_nr.retries, 0)
        self.assertEqual(c_nr["n"], 1)

        # 4. Cancellation during retry
        t_can_holder: dict[str, str] = {}
        def _cancel_mid_retry():
            q.cancel(t_can_holder["id"])
            return AgentResult(success=False, agent_id="reasoning", task_id="s4", execution_id="e1", errors=["interrupted"])
        t_can = q.submit(_cancel_mid_retry, max_retries=3)
        t_can_holder["id"] = t_can.task_id
        d_can = q.execute_task(t_can.task_id)
        self.assertEqual(d_can.state, "CANCELLED")
        q.shutdown()


if __name__ == "__main__":
    unittest.main()
