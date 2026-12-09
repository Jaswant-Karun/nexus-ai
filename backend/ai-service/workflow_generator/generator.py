"""Automated workflow DAG generation via unified LLM gateway."""

from __future__ import annotations

import uuid

from providers.client import complete_json
from schemas.workflow import (
    GeneratedWorkflow,
    NodeKind,
    WorkflowEdge,
    WorkflowGenerateRequest,
    WorkflowGenerateResponse,
    WorkflowNode,
    WorkflowOptimizeRequest,
)

_SYSTEM = """You are a workflow architect for NEXUS AI platform.
Design optimal multi-agent workflow DAGs.

Return ONLY valid JSON:
{
  "name": "Workflow name",
  "description": "What it does",
  "reasoning": "Why this structure",
  "estimated_duration": "e.g. 5-10 minutes",
  "nodes": [
    {
      "id": "n1",
      "kind": "trigger|agent|action|condition|output|transform|api_call",
      "label": "Short label",
      "description": "What this node does",
      "config": {"key": "value"},
      "position": {"x": 0, "y": 0}
    }
  ],
  "edges": [
    {"id": "e1", "source": "n1", "target": "n2", "label": "", "condition": ""}
  ]
}"""


def generate_workflow(req: WorkflowGenerateRequest) -> WorkflowGenerateResponse:
    agents_info = (
        f"Available agents: {', '.join(req.available_agents)}"
        if req.available_agents
        else "Use any appropriate agent types."
    )
    tools_info = (
        f"Available tools: {', '.join(req.available_tools)}"
        if req.available_tools
        else ""
    )
    constraints = (
        "\nConstraints:\n" + "\n".join(f"- {c}" for c in req.constraints)
        if req.constraints
        else ""
    )

    user_msg = (
        f"Goal: {req.goal}\n"
        f"Context: {req.context or 'General enterprise workflow'}\n"
        f"{agents_info}\n{tools_info}{constraints}\n"
        f"Max nodes: {req.max_nodes}"
    )

    data, resp = complete_json(
        [
            {"role": "system", "content": _SYSTEM},
            {"role": "user", "content": user_msg},
        ],
        model=req.model or "auto",
        temperature=0.3,
        task_type="planning",
    )
    if not isinstance(data, dict):
        data = {}

    nodes = [
        WorkflowNode(
            id=n.get("id", f"n{i + 1}"),
            kind=NodeKind(n.get("kind", "action")),
            label=n.get("label", ""),
            description=n.get("description", ""),
            config=n.get("config", {}),
            position=n.get("position", {"x": i * 150, "y": 0}),
        )
        for i, n in enumerate(data.get("nodes", []))
    ]
    edges = [
        WorkflowEdge(
            id=e.get("id", f"e{i}"),
            source=e["source"],
            target=e["target"],
            label=e.get("label", ""),
            condition=e.get("condition", ""),
        )
        for i, e in enumerate(data.get("edges", []))
    ]

    workflow = GeneratedWorkflow(
        name=data.get("name", f"Workflow_{uuid.uuid4().hex[:6]}"),
        description=data.get("description", ""),
        nodes=nodes,
        edges=edges,
        reasoning=data.get("reasoning", ""),
        estimated_duration=data.get("estimated_duration", "Unknown"),
    )
    return WorkflowGenerateResponse(
        workflow=workflow,
        model=resp.model,
        tokens_used=resp.total_tokens,
    )


def optimize_workflow(req: WorkflowOptimizeRequest) -> WorkflowGenerateResponse:
    """Restructure an existing workflow for a given goal via unified gateway."""
    wf_summary = (
        f"Name: {req.workflow.name}\n"
        f"Nodes: {[n.label for n in req.workflow.nodes]}\n"
        f"Edges: {[(e.source, e.target) for e in req.workflow.edges]}"
    )
    opt_req = WorkflowGenerateRequest(
        goal=f"Optimise this workflow for {req.optimization_goal}:\n{wf_summary}",
        constraints=[f"Optimise for {req.optimization_goal}"],
        max_nodes=max(len(req.workflow.nodes), 3),
        model=req.model,
    )
    return generate_workflow(opt_req)
