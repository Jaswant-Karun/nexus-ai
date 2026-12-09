"""Task decomposition and multi-step execution planning via unified LLM gateway."""

from __future__ import annotations

import json
import uuid

from providers.client import complete_json
from schemas.planner import (
    ExecutionPlan,
    PlanRequest,
    PlanResponse,
    SubTask,
    TaskPriority,
)

_SYSTEM = """You are an expert AI task planner for the NEXUS AI platform.
Given a goal, decompose it into clear, actionable subtasks.

IMPORTANT: Respond ONLY with valid JSON in this exact structure:
{
  "strategy": "<brief strategy description>",
  "reasoning": "<why this decomposition>",
  "subtasks": [
    {
      "id": "t1",
      "title": "<short title>",
      "description": "<what to do>",
      "priority": "high|medium|low|critical",
      "depends_on": [],
      "agent_role": "analyst|researcher|coder|critic|summarizer|orchestrator",
      "estimated_tokens": 500,
      "tools_required": ["tool_name"]
    }
  ],
  "execution_order": ["t1", "t2"]
}"""


def create_plan(req: PlanRequest) -> PlanResponse:
    context_block = f"\nContext:\n{req.context}" if req.context else ""
    constraints = "\n".join(f"- {c}" for c in req.constraints) if req.constraints else "None"
    tools_avail = ", ".join(req.available_tools) if req.available_tools else "general tools"

    user_msg = (
        f"Goal: {req.goal}{context_block}\n"
        f"Constraints:\n{constraints}\n"
        f"Available tools: {tools_avail}\n"
        f"Max subtasks: {req.max_subtasks}"
    )

    data, resp = complete_json(
        [
            {"role": "system", "content": _SYSTEM},
            {"role": "user", "content": user_msg},
        ],
        model=req.model or "auto",
        temperature=0.2,
        max_tokens=1600,
        task_type="planning",
    )

    if not isinstance(data, dict):
        data = {}

    subtasks = [
        SubTask(
            id=s.get("id", f"t{i + 1}"),
            title=s.get("title", f"Step {i + 1}"),
            description=s.get("description", ""),
            priority=TaskPriority(s.get("priority", "medium")),
            depends_on=s.get("depends_on", []),
            agent_role=s.get("agent_role", "general"),
            estimated_tokens=s.get("estimated_tokens", 500),
            tools_required=s.get("tools_required", []),
        )
        for i, s in enumerate(data.get("subtasks", []))
    ]

    total_tok = sum(s.estimated_tokens for s in subtasks)
    plan = ExecutionPlan(
        plan_id=f"plan_{uuid.uuid4().hex[:8]}",
        goal=req.goal,
        strategy=data.get("strategy", ""),
        subtasks=subtasks,
        execution_order=data.get("execution_order", [s.id for s in subtasks]),
        total_estimated_tokens=total_tok,
        reasoning=data.get("reasoning", ""),
    )
    return PlanResponse(plan=plan, model=resp.model, tokens_used=resp.total_tokens)
