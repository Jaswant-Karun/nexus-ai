"""Task decomposition and multi-step execution planning via unified LLM gateway."""

from __future__ import annotations

import json
import uuid

from local_engine.task_models import get_task_model_registry
from providers.base import ProviderError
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

    try:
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
        model_used = resp.model
        tokens_used = resp.total_tokens
    except ProviderError:
        # Offline / pre-GGUF fallback: use trained NEXUS specialized task models + DAG validation
        reg = get_task_model_registry()
        intent_res = reg.predict_intent(req.goal)
        domain_res = reg.predict_domain(req.goal)
        comp_res = reg.assess_complexity(req.goal)
        wf_res = reg.plan_workflow(req.goal)
        nodes = wf_res["nodes"][: req.max_subtasks]
        edges = wf_res["edges"]
        deps_map: dict[str, list[str]] = {n["id"]: [] for n in nodes}
        for e in edges:
            if e["target"] in deps_map and e["source"] in deps_map:
                deps_map[e["target"]].append(e["source"])
        data = {
            "strategy": f"NEXUS trained ML planner ({wf_res['pattern']}, complexity={comp_res['complexity']})",
            "reasoning": (
                f"Intent={intent_res['intent']} ({intent_res['confidence']}), "
                f"Domains={domain_res['domains']}, Complexity={comp_res['complexity']}"
            ),
            "subtasks": [
                {
                    "id": n["id"],
                    "title": f"Execute {n['agent']} stage",
                    "description": f"Run {n['agent']} specialist for goal: {req.goal[:120]}",
                    "priority": "high" if comp_res["complexity"] in {"complex", "expert"} else "medium",
                    "depends_on": deps_map.get(n["id"], []),
                    "agent_role": n["agent"],
                    "estimated_tokens": 0,
                    "tools_required": [],
                }
                for n in nodes
            ],
            "execution_order": [n["id"] for n in nodes],
        }
        model_used = "nexus-specialized-task-models"
        tokens_used = 0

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
        estimated_total_tokens=total_tok,
        reasoning=data.get("reasoning", ""),
    )
    return PlanResponse(plan=plan, model=model_used, tokens_used=tokens_used)
