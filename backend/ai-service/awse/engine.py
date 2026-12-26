"""Independent AWSE Engine orchestrating understanding, synthesis, validation, and Milestone 5 execution."""

from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any

from agents.communication.coordinator import MultiAgentCoordinator, WorkflowStepSpec
from agents.communication.exceptions import UnauthorizedMessageError
from awse.capability_matcher import discover_and_match_agents
from awse.explainability import build_explanation
from awse.quality import evaluate_plan_quality
from awse.requirements import extract_requirements
from awse.schemas import (
    AwseExecutionRecord,
    AwseExplanation,
    AwseWorkflowPlan,
    ExecutionMode,
    ExtractedRequirements,
    TaskUnderstanding,
    ValidationReport,
)
from awse.synthesizer import synthesize_workflow
from awse.understanding import understand_task
from awse.validator import validate_workflow_plan
from local_engine.task_models import TaskModelRegistry, get_task_model_registry
from memory.engine import LocalMemoryEngine, get_memory_engine


class AwseEngine:
    """Central Independent Adaptive Workflow Synthesis Engine."""

    def __init__(
        self,
        *,
        coordinator: MultiAgentCoordinator | None = None,
        task_models: TaskModelRegistry | None = None,
        memory_engine: LocalMemoryEngine | None = None,
    ) -> None:
        self.coordinator = coordinator or MultiAgentCoordinator()
        self.task_models = task_models or get_task_model_registry()
        self.memory = memory_engine or get_memory_engine()
        self._lock = threading.RLock()
        self._records: dict[str, AwseExecutionRecord] = {}

    def analyze(self, task_text: str, *, explicit_constraints: list[str] | None = None) -> tuple[TaskUnderstanding, ExtractedRequirements]:
        understanding = understand_task(task_text, registry=self.task_models)
        requirements = extract_requirements(understanding, explicit_constraints=explicit_constraints)
        return understanding, requirements

    def plan(
        self,
        *,
        task_text: str,
        organization_id: str,
        user_id: str,
        explicit_constraints: list[str] | None = None,
        caller_permissions: set[str] | None = None,
        mode: ExecutionMode = "plan_only",
    ) -> AwseExecutionRecord:
        understanding, requirements = self.analyze(task_text, explicit_constraints=explicit_constraints)
        registered = self.coordinator.discover_agents()
        matches, selected_ids = discover_and_match_agents(
            requirements,
            registered_agents=registered,
            caller_permissions=caller_permissions,
        )
        requirements.required_agents = selected_ids

        plan = synthesize_workflow(
            requirements=requirements,
            matches=matches,
            registered_agents=registered,
        )
        # Retrieve relevant prior memories scoped to org + user
        try:
            mem_hits = self.memory.store.search(
                query=understanding.normalized_request,
                organization_id=organization_id,
                user_id=user_id,
                top_k=3,
            ).hits
            if mem_hits:
                plan.assumptions.append(f"Retrieved {len(mem_hits)} relevant prior memory record(s).")
        except Exception:
            pass
        validation = validate_workflow_plan(
            plan,
            registered_agents=registered,
            caller_permissions=caller_permissions,
        )
        plan.validation_status = validation
        quality = evaluate_plan_quality(requirements=requirements, plan=plan, validation=validation)

        status: str = "validated" if validation.valid else "rejected"
        if validation.valid and mode == "human_approval" and requirements.approval_required:
            status = "awaiting_approval"

        explanation = build_explanation(
            understanding=understanding,
            requirements=requirements,
            matches=matches,
            plan=plan,
            validation=validation,
            execution_status=status,
        )
        rec = AwseExecutionRecord(
            workflow_id=plan.workflow_id,
            organization_id=organization_id,
            user_id=user_id,
            mode=mode,
            status=status,  # type: ignore[arg-type]
            understanding=understanding,
            requirements=requirements,
            plan=plan,
            quality=quality,
            explanation=explanation,
        )
        with self._lock:
            self._records[plan.workflow_id] = rec
        return rec

    def validate_plan(
        self,
        plan: AwseWorkflowPlan,
        *,
        caller_permissions: set[str] | None = None,
    ) -> ValidationReport:
        return validate_workflow_plan(
            plan,
            registered_agents=self.coordinator.discover_agents(),
            caller_permissions=caller_permissions,
        )

    def execute(
        self,
        *,
        task_text: str,
        organization_id: str,
        user_id: str,
        explicit_constraints: list[str] | None = None,
        caller_permissions: set[str] | None = None,
        mode: ExecutionMode = "execute",
        approved: bool = False,
        executor_fn=None,
    ) -> AwseExecutionRecord:
        rec = self.plan(
            task_text=task_text,
            organization_id=organization_id,
            user_id=user_id,
            explicit_constraints=explicit_constraints,
            caller_permissions=caller_permissions,
            mode=mode,
        )
        if not rec.plan.validation_status.valid or mode in {"plan_only", "validate_only"}:
            return rec
        if mode == "human_approval" and rec.requirements.approval_required and not approved:
            return rec

        steps = [
            WorkflowStepSpec(
                step_id=n.node_id,
                agent_id=n.agent_id,
                task=n.task_description,
                depends_on=list(n.dependencies),
                timeout_s=n.timeout,
                max_retries=int((n.retry_policy or {}).get("max_retries", 1)),
            )
            for n in rec.plan.nodes
        ]
        exec_out = self.coordinator.execute_workflow(
            workflow_id=rec.workflow_id,
            organization_id=organization_id,
            user_id=user_id,
            user_problem=rec.understanding.normalized_request,
            steps=steps,
            strategy=rec.plan.strategy,
            executor_fn=executor_fn,
        )
        all_ok = all(bool(r.get("success")) for r in (exec_out.get("results") or {}).values())
        final_status = "completed" if all_ok else "failed"
        rec.status = final_status  # type: ignore[assignment]
        rec.execution_result = exec_out
        rec.explanation.execution_status = final_status
        rec.updated_at = datetime.now(timezone.utc).isoformat()
        try:
            self.memory.store.create(
                organization_id=organization_id,
                user_id=user_id,
                content=f"Workflow {rec.workflow_id} ({rec.plan.strategy}) finished with status={final_status} for: {rec.understanding.objective[:160]}",
                memory_type="workflow",
                workflow_id=rec.workflow_id,
                source_type="workflow",
                source_reference=rec.workflow_id,
                importance=6,
                verification_status="system_confirmed",
            )
        except Exception:
            pass
        with self._lock:
            self._records[rec.workflow_id] = rec
        return rec

    def list_workflows(self, *, organization_id: str) -> list[AwseExecutionRecord]:
        with self._lock:
            return [r for r in self._records.values() if r.organization_id == organization_id]

    def get_workflow(self, workflow_id: str, *, organization_id: str) -> AwseExecutionRecord | None:
        with self._lock:
            rec = self._records.get(workflow_id)
            if rec is None:
                return None
            if rec.organization_id != organization_id:
                raise UnauthorizedMessageError("Organization isolation violation on AWSE workflow.")
            return rec

    def get_explanation(self, workflow_id: str, *, organization_id: str) -> AwseExplanation | None:
        rec = self.get_workflow(workflow_id, organization_id=organization_id)
        return rec.explanation if rec else None


_AWSE_LOCK = threading.Lock()
_AWSE_SINGLETON: AwseEngine | None = None


def get_awse_engine() -> AwseEngine:
    global _AWSE_SINGLETON
    with _AWSE_LOCK:
        if _AWSE_SINGLETON is None:
            _AWSE_SINGLETON = AwseEngine()
        return _AWSE_SINGLETON
