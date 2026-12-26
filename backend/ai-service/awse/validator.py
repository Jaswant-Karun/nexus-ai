"""Strict Workflow DAG & Safety Validator for AWSE."""

from __future__ import annotations

from typing import Any

from awse.schemas import AwseWorkflowPlan, ValidationReport

MAX_WORKFLOW_DEPTH = 10
MAX_PARALLEL_WIDTH = 4
MAX_RETRIES_ALLOWED = 3


def validate_workflow_plan(
    plan: AwseWorkflowPlan,
    *,
    registered_agents: list[dict[str, Any]],
    caller_permissions: set[str] | None = None,
) -> ValidationReport:
    errors: list[str] = []
    warnings: list[str] = []
    by_id = {str(a["id"]).lower(): a for a in registered_agents}

    if not plan.nodes:
        errors.append("Workflow contains zero nodes.")
        return ValidationReport(valid=False, errors=errors, warnings=warnings)

    node_ids = [n.node_id for n in plan.nodes]
    if len(node_ids) != len(set(node_ids)):
        errors.append("Duplicate node_id detected in workflow.")

    node_map = {n.node_id: n for n in plan.nodes}
    indeg = {nid: 0 for nid in node_map}
    adj: dict[str, list[str]] = {nid: [] for nid in node_map}

    for n in plan.nodes:
        aid = n.agent_id.strip().lower()
        spec = by_id.get(aid)
        if spec is None:
            errors.append(f"Node '{n.node_id}' references unknown agent '{n.agent_id}'.")
        elif not spec.get("enabled", True):
            errors.append(f"Node '{n.node_id}' references disabled agent '{n.agent_id}'.")

        retries = int((n.retry_policy or {}).get("max_retries", 0))
        if retries < 0 or retries > MAX_RETRIES_ALLOWED:
            errors.append(f"Node '{n.node_id}' retry count {retries} exceeds safe limit ({MAX_RETRIES_ALLOWED}).")

        if caller_permissions is not None and "*" not in caller_permissions:
            req = set(n.required_permissions or ["agent:execute"])
            if "agent:execute" not in caller_permissions and not req.issubset(caller_permissions):
                errors.append(f"Unauthorized execution: caller lacks permissions {sorted(req)} for node '{n.node_id}'.")

        if n.execution_policy == "conditional" and not (n.condition and n.condition.strip()):
            errors.append(f"Conditional node '{n.node_id}' is missing a condition expression.")

        for dep in n.dependencies:
            if dep not in node_map:
                errors.append(f"Node '{n.node_id}' references missing dependency '{dep}'.")
            elif dep == n.node_id:
                errors.append(f"Node '{n.node_id}' has a self-referential dependency.")
            else:
                adj[dep].append(n.node_id)
                indeg[n.node_id] += 1

    # Topological wave check for cycles, depth, and parallelism
    frontier = [nid for nid, deg in indeg.items() if deg == 0]
    visited = 0
    depth = 0
    while frontier:
        depth += 1
        if len(frontier) > MAX_PARALLEL_WIDTH:
            errors.append(f"Wave {depth} exceeds maximum parallel width ({len(frontier)} > {MAX_PARALLEL_WIDTH}).")
        next_frontier: list[str] = []
        for nid in frontier:
            visited += 1
            for nxt in adj[nid]:
                indeg[nxt] -= 1
                if indeg[nxt] == 0:
                    next_frontier.append(nxt)
        frontier = next_frontier

    if visited != len(node_map):
        errors.append("Circular dependency detected in workflow DAG.")
    if depth > MAX_WORKFLOW_DEPTH:
        errors.append(f"Workflow depth {depth} exceeds maximum allowed depth ({MAX_WORKFLOW_DEPTH}).")

    return ValidationReport(valid=(len(errors) == 0), errors=errors, warnings=warnings)
