"""NEXUS AI — Planner Agent (DAG goal decomposition and failure replanning)."""

from __future__ import annotations

import json
import os
import sys
import uuid
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Planner Agent.
Decompose the goal into ordered subtasks. Return ONLY strictly valid JSON:
{
  "plan_id": "<id>",
  "goal": "<goal>",
  "strategy": "<strategy>",
  "reasoning": "<why this structure works>",
  "subtasks": [
    {
      "id": "t1",
      "title": "<short title>",
      "description": "<concrete deliverable>",
      "priority": "high|medium|low|critical",
      "agent_role": "analytics|code|critic|knowledge|memory|planner|reasoning|recommendation|report|research|search|summarizer|validator",
      "depends_on": [],
      "estimated_tokens": 500,
      "tools": []
    }
  ],
  "execution_order": ["t1"]
}"""


class PlannerOutput(BaseModel):
    agent: str = "planner-agent"
    plan_id: str
    goal: str
    strategy: str = "Sequential"
    reasoning: str = ""
    subtasks: list[dict[str, Any]] = Field(default_factory=list)
    execution_order: list[str] = Field(default_factory=list)
    replanned: bool = False
    tokens_used: int = 0
    model: str = "auto"


class PlannerAgent(BaseSpecializedAgent):
    agent_type = "planner"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("planner")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        constraints = [str(c) for c in req.data.get("constraints", [])] if isinstance(req.data.get("constraints"), list) else None
        return self.plan(req.task, context=req.context, constraints=constraints, max_steps=req.max_steps)

    def plan(
        self,
        goal: str,
        context: str = "",
        constraints: list[str] | None = None,
        max_steps: int = 8,
    ) -> dict[str, Any]:
        parts = [f"Goal: {goal}"]
        if context:
            parts.append(f"Context: {context}")
        if constraints:
            parts.append("Constraints:\n" + "\n".join(f"- {c}" for c in constraints))
        parts.append(f"Max subtasks: {max_steps}")

        self._log("tool.dag_decomposer", f"Planning goal up to {max_steps} steps")
        parsed, resp = self.llm_json(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": "\n".join(parts)}]
        )
        data = parsed if isinstance(parsed, dict) else {}
        subtasks = list(data.get("subtasks", []))[:max_steps]
        exec_order = list(data.get("execution_order", [str(t.get("id", f"t{i+1}")) for i, t in enumerate(subtasks)]))

        return PlannerOutput(
            plan_id=str(data.get("plan_id") or f"plan_{uuid.uuid4().hex[:8]}"),
            goal=str(data.get("goal") or goal),
            strategy=str(data.get("strategy") or "Sequential"),
            reasoning=str(data.get("reasoning") or ""),
            subtasks=subtasks,
            execution_order=exec_order,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def replan(self, original_plan: dict[str, Any], failed_task_id: str, failure_reason: str) -> dict[str, Any]:
        prompt = (
            f"Original plan:\n{json.dumps(original_plan, indent=2)[:2500]}\n\n"
            f"Task '{failed_task_id}' failed: {failure_reason}\nCreate a revised plan."
        )
        parsed, resp = self.llm_json(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
        )
        data = parsed if isinstance(parsed, dict) else {}
        return PlannerOutput(
            plan_id=str(data.get("plan_id") or f"plan_{uuid.uuid4().hex[:8]}"),
            goal=str(original_plan.get("goal", "")),
            strategy=str(data.get("strategy") or "Adaptive Replan"),
            reasoning=str(data.get("reasoning") or ""),
            subtasks=list(data.get("subtasks", [])),
            execution_order=list(data.get("execution_order", [])),
            replanned=True,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()


def create_agent(spec: AgentSpec | None = None) -> PlannerAgent:
    return PlannerAgent(spec=spec)


def run(goal: str, context: str = "", max_steps: int = 8) -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=goal, context=context, max_steps=max_steps))
    return res.data if res.success else {"agent": "planner-agent", "goal": goal, "subtasks": [], "error": res.error}
