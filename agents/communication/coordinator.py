"""Unified Multi-Agent Execution Coordinator (Sequential, Parallel, Conditional, Hybrid)."""

from __future__ import annotations

import concurrent.futures
import sys
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Literal

from agents.communication.exceptions import (
    CircularDependencyError,
    CollaborationLimitError,
)
from agents.communication.event_bus import InternalEventBus
from agents.communication.message import AgentResult, InternalMessage
from agents.communication.message_types import MessagePriority, MessageType
from agents.communication.permissions import verify_message_permissions
from agents.communication.shared_context import SharedContextStore, SharedWorkflowContext
from agents.communication.task_queue import InternalTaskQueue

_AGENTS_ROOT = Path(__file__).resolve().parents[1]
if str(_AGENTS_ROOT) not in sys.path:
    sys.path.insert(0, str(_AGENTS_ROOT))

from shared.contracts import AgentInput  # noqa: E402
from shared.registry import execute_registered_agent, list_registered_agents  # noqa: E402


@dataclass
class WorkflowStepSpec:
    step_id: str
    agent_id: str
    task: str
    depends_on: list[str] = field(default_factory=list)
    condition: Callable[[dict[str, AgentResult]], bool] | None = None
    priority: int = MessagePriority.NORMAL.value
    timeout_s: float = 30.0
    max_retries: int = 1


class MultiAgentCoordinator:
    """Coordinates specialist agents over InternalEventBus, InternalTaskQueue, and SharedContextStore."""

    def __init__(
        self,
        *,
        event_bus: InternalEventBus | None = None,
        context_store: SharedContextStore | None = None,
        task_queue: InternalTaskQueue | None = None,
        max_collaboration_depth: int = 6,
        max_messages_per_execution: int = 100,
    ) -> None:
        self.bus = event_bus or InternalEventBus()
        self.contexts = context_store or SharedContextStore()
        self.queue = task_queue or InternalTaskQueue(max_workers=4, max_queue_size=128)
        self.max_collaboration_depth = max_collaboration_depth
        self.max_messages_per_execution = max_messages_per_execution
        self._registered_agents: set[str] = {str(s["type"]).lower() for s in list_registered_agents()}

    def register_agent(self, agent_id: str) -> None:
        aid = agent_id.strip().lower()
        if aid in self._registered_agents:
            raise ValueError(f"Duplicate agent registration rejected: '{aid}'")
        self._registered_agents.add(aid)

    def discover_agents(self, capability: str | None = None) -> list[dict[str, Any]]:
        specs = list_registered_agents()
        out: list[dict[str, Any]] = []
        for s in specs:
            tools = s.get("tools") or []
            caps = [str(t.get("name", "")) for t in tools if isinstance(t, dict)] + [str(s.get("category", "")).lower()]
            resp = str(s.get("responsibility", ""))
            if capability and capability.lower() not in " ".join(caps).lower() and capability.lower() not in resp.lower():
                continue
            policy = s.get("policy") or {}
            out.append({
                "id": s.get("type"),
                "name": s.get("name"),
                "description": s.get("description"),
                "version": s.get("version", "2.0.0"),
                "enabled": s.get("enabled", True),
                "permissions": s.get("permissions", []),
                "capabilities": caps,
                "timeout_seconds": policy.get("timeout_seconds", 45.0),
                "max_retries": policy.get("max_retries", 2),
            })
        return out

    @staticmethod
    def validate_dag(steps: list[WorkflowStepSpec]) -> list[list[str]]:
        """Kahn's topological wave grouping; raises CircularDependencyError on cycles."""
        by_id = {s.step_id: s for s in steps}
        indeg: dict[str, int] = {s.step_id: 0 for s in steps}
        adj: dict[str, list[str]] = {s.step_id: [] for s in steps}
        for s in steps:
            for dep in s.depends_on:
                if dep not in by_id or dep == s.step_id:
                    raise CircularDependencyError(f"Invalid or self-referential dependency '{dep}' on step '{s.step_id}'.")
                adj[dep].append(s.step_id)
                indeg[s.step_id] += 1

        waves: list[list[str]] = []
        frontier = [sid for sid, d in indeg.items() if d == 0]
        visited = 0
        while frontier:
            waves.append(list(frontier))
            next_frontier: list[str] = []
            for sid in frontier:
                visited += 1
                for nxt in adj[sid]:
                    indeg[nxt] -= 1
                    if indeg[nxt] == 0:
                        next_frontier.append(nxt)
            frontier = next_frontier

        if visited != len(steps):
            raise CircularDependencyError("Circular dependency detected in workflow DAG.")
        return waves

    def collaborate(
        self,
        *,
        sender_agent: str,
        receiver_agent: str,
        message_type: MessageType,
        payload: dict[str, Any],
        workflow_id: str,
        execution_id: str,
        correlation_id: str,
        organization_id: str,
        depth: int = 1,
        message_count: int = 0,
    ) -> InternalMessage:
        if depth > self.max_collaboration_depth or message_count >= self.max_messages_per_execution:
            raise CollaborationLimitError("Collaboration depth or message limit reached.")
        msg = InternalMessage(
            workflow_id=workflow_id,
            execution_id=execution_id,
            sender_agent=sender_agent,
            receiver_agent=receiver_agent,
            message_type=message_type,
            payload=payload,
            correlation_id=correlation_id,
        )
        verify_message_permissions(
            msg,
            registered_agents=self._registered_agents,
            caller_org_id=organization_id,
            workflow_org_id=organization_id,
        )
        self.bus.publish(msg)
        return msg

    def execute_workflow(
        self,
        *,
        workflow_id: str,
        organization_id: str,
        user_id: str,
        user_problem: str,
        steps: list[WorkflowStepSpec],
        strategy: Literal["sequential", "parallel", "conditional", "hybrid"] = "hybrid",
        executor_fn: Callable[[WorkflowStepSpec, SharedWorkflowContext], AgentResult] | None = None,
    ) -> dict[str, Any]:
        execution_id = f"exec_{uuid.uuid4().hex[:12]}"
        correlation_id = f"corr_{uuid.uuid4().hex[:12]}"
        waves = self.validate_dag(steps)
        step_map = {s.step_id: s for s in steps}

        ctx = self.contexts.create(
            SharedWorkflowContext(
                workflow_id=workflow_id,
                execution_id=execution_id,
                organization_id=organization_id,
                user_id=user_id,
                user_problem=user_problem,
                selected_agents=[s.agent_id for s in steps],
                workflow_dag={
                    "strategy": strategy,
                    "waves": waves,
                    "steps": [{"step_id": s.step_id, "agent_id": s.agent_id, "depends_on": s.depends_on} for s in steps],
                },
            )
        )

        self.bus.publish(
            InternalMessage(
                workflow_id=workflow_id,
                execution_id=execution_id,
                sender_agent="coordinator",
                receiver_agent="*",
                message_type=MessageType.WORKFLOW_EVENT,
                payload={"event": "workflow_started", "strategy": strategy, "step_count": len(steps)},
                correlation_id=correlation_id,
            )
        )

        results: dict[str, AgentResult] = {}
        started_all = time.perf_counter()

        def _run_step(step: WorkflowStepSpec) -> AgentResult:
            if step.condition is not None and not step.condition(results):
                return AgentResult(
                    success=True,
                    agent_id=step.agent_id,
                    task_id=step.step_id,
                    execution_id=execution_id,
                    output={"skipped": True, "reason": "condition_false"},
                    metadata={"skipped": True},
                )

            req_msg = InternalMessage(
                workflow_id=workflow_id,
                execution_id=execution_id,
                task_id=step.step_id,
                sender_agent="coordinator",
                receiver_agent=step.agent_id,
                message_type=MessageType.TASK_REQUEST,
                payload={"task": step.task},
                correlation_id=correlation_id,
                priority=step.priority,
            )
            verify_message_permissions(
                req_msg,
                registered_agents=self._registered_agents,
                caller_org_id=organization_id,
                workflow_org_id=organization_id,
            )
            self.bus.publish(req_msg)

            def _invoke() -> AgentResult:
                t0 = time.perf_counter()
                if executor_fn is not None:
                    return executor_fn(step, ctx)

                # Gather bounded upstream outputs from completed dependencies
                upstream_notes: list[str] = []
                for dep_id in step.depends_on:
                    dep_res = results.get(dep_id)
                    if dep_res and dep_res.success and isinstance(dep_res.output, dict):
                        ans_txt = str(dep_res.output.get("answer") or "").strip()
                        if ans_txt:
                            upstream_notes.append(f"[{dep_res.agent_id}]: {ans_txt[:500]}")

                retrieved_docs: list[str] = []
                if step.agent_id in {"knowledge", "research", "reasoning", "report"}:
                    try:
                        from knowledge.engine import get_knowledge_engine

                        ke = get_knowledge_engine()
                        if ke.list_documents(organization_id=organization_id):
                            g_ans = ke.retrieve_grounded(
                                query=user_problem,
                                organization_id=organization_id,
                                top_k=3,
                                use_llm=False,
                            )
                            if g_ans.sufficient_evidence:
                                retrieved_docs = list(g_ans.supported_facts[:3])
                    except Exception:
                        pass

                combined_ctx = user_problem
                if upstream_notes:
                    combined_ctx = f"{user_problem}\n\nUpstream Agent Outputs:\n" + "\n".join(upstream_notes)
                combined_ctx = combined_ctx[:2400]

                raw = execute_registered_agent(
                    step.agent_id,
                    AgentInput(
                        task=step.task,
                        context=combined_ctx,
                        documents=retrieved_docs,
                        timeout_seconds=step.timeout_s,
                        max_retries=step.max_retries,
                    ),
                )
                return AgentResult(
                    success=(raw.status == "completed"),
                    agent_id=step.agent_id,
                    task_id=step.step_id,
                    execution_id=execution_id,
                    output={"answer": raw.answer, "data": raw.data},
                    errors=[raw.error] if raw.error else [],
                    execution_duration=round((time.perf_counter() - t0) * 1000, 2),
                    metadata={"model_used": raw.model_used, "retries": raw.retries},
                )

            qt = self.queue.submit(
                _invoke,
                task_id=f"{execution_id}:{step.step_id}",
                priority=step.priority,
                max_retries=step.max_retries,
                timeout_s=step.timeout_s,
            )
            done = self.queue.execute_task(qt.task_id)
            if done.state == "COMPLETED" and isinstance(done.result, AgentResult):
                res = done.result
            else:
                res = AgentResult(
                    success=False,
                    agent_id=step.agent_id,
                    task_id=step.step_id,
                    execution_id=execution_id,
                    errors=[done.error or f"Task ended in state {done.state}"],
                    metadata={"queue_state": done.state, "retries": done.retries},
                )

            self.bus.publish(
                InternalMessage(
                    workflow_id=workflow_id,
                    execution_id=execution_id,
                    task_id=step.step_id,
                    sender_agent=step.agent_id,
                    receiver_agent="coordinator",
                    message_type=MessageType.TASK_COMPLETED if res.success else MessageType.TASK_FAILED,
                    payload={"success": res.success, "duration_ms": res.execution_duration},
                    correlation_id=correlation_id,
                    parent_message_id=req_msg.message_id,
                )
            )
            return res

        if strategy == "sequential":
            waves = [[sid] for wave in waves for sid in wave]

        for wave in waves:
            if len(wave) == 1:
                sid = wave[0]
                results[sid] = _run_step(step_map[sid])
            else:
                with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(wave))) as pool:
                    fut_map = {pool.submit(_run_step, step_map[sid]): sid for sid in wave}
                    for fut, sid in fut_map.items():
                        results[sid] = fut.result()

        total_ms = round((time.perf_counter() - started_all) * 1000, 2)
        latest = self.contexts.get(execution_id, organization_id=organization_id)
        assert latest is not None
        self.contexts.update(
            execution_id,
            expected_version=latest.version,
            organization_id=organization_id,
            patch={
                "agent_outputs": {k: v.model_dump() for k, v in results.items()},
                "execution_metrics": {"total_duration_ms": total_ms, "steps": len(steps)},
                "final_result": {
                    "success": all(r.success for r in results.values()),
                    "completed_steps": sum(1 for r in results.values() if r.success),
                    "failed_steps": sum(1 for r in results.values() if not r.success),
                },
            },
        )

        self.bus.publish(
            InternalMessage(
                workflow_id=workflow_id,
                execution_id=execution_id,
                sender_agent="coordinator",
                receiver_agent="*",
                message_type=MessageType.WORKFLOW_EVENT,
                payload={"event": "workflow_completed", "duration_ms": total_ms},
                correlation_id=correlation_id,
            )
        )

        return {
            "workflow_id": workflow_id,
            "execution_id": execution_id,
            "correlation_id": correlation_id,
            "strategy": strategy,
            "waves": waves,
            "duration_ms": total_ms,
            "results": {k: v.model_dump() for k, v in results.items()},
            "trace": self.bus.get_history(execution_id=execution_id),
        }
