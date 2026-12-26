"""Resource-aware Dynamic Workflow DAG Synthesizer for AWSE."""

from __future__ import annotations

import psutil

from awse.schemas import (
    AwseEdge,
    AwseNode,
    AwseWorkflowPlan,
    CapabilityMatch,
    ExtractedRequirements,
    WorkflowStrategy,
)


def _select_strategy(
    selected_agents: list[str],
    req: ExtractedRequirements,
    available_ram_mb: float,
) -> WorkflowStrategy:
    if available_ram_mb < 1024.0:
        return "sequential"
    parallel_candidates = [a for a in selected_agents if a in {"research", "knowledge", "analytics", "memory"}]
    has_conditional = "critic" in selected_agents and "validator" in selected_agents
    if len(parallel_candidates) >= 2 and has_conditional:
        return "hybrid"
    if len(parallel_candidates) >= 2:
        return "parallel"
    if has_conditional and req.complexity in {"complex", "expert"}:
        return "conditional"
    return "sequential"


def synthesize_workflow(
    *,
    requirements: ExtractedRequirements,
    matches: list[CapabilityMatch],
    registered_agents: list[dict],
    max_parallel: int = 3,
) -> AwseWorkflowPlan:
    selected_agents = [m.agent_id for m in matches if m.selected]
    if not selected_agents:
        selected_agents = ["planner", "reasoning", "validator"]

    by_id = {str(a["id"]).lower(): a for a in registered_agents}
    vm = psutil.virtual_memory()
    available_ram_mb = round(vm.available / (1024 * 1024), 1)
    strategy = _select_strategy(selected_agents, requirements, available_ram_mb)

    nodes: list[AwseNode] = []
    edges: list[AwseEdge] = []
    conditions: dict[str, str] = {}

    def _perms(aid: str) -> list[str]:
        spec = by_id.get(aid) or {}
        return list(spec.get("permissions") or ["agent:execute"])

    def _timeout(aid: str) -> float:
        spec = by_id.get(aid) or {}
        return float(spec.get("timeout_seconds") or 30.0)

    # Wave 1: Planner (if selected) or first primary node
    idx = 1
    entry_ids: list[str] = []
    if "planner" in selected_agents:
        nid = f"n{idx}"
        idx += 1
        nodes.append(
            AwseNode(
                node_id=nid,
                agent_id="planner",
                task_description=f"Decompose objective: {requirements.objective}",
                input_mapping={"objective": "task.objective"},
                output_schema={"plan": "json"},
                dependencies=[],
                execution_policy="required",
                timeout=min(45.0, _timeout("planner")),
                retry_policy={"max_retries": 1},
                required_permissions=_perms("planner"),
            )
        )
        entry_ids = [nid]

    # Wave 2: Gatherers (research, knowledge, memory, analytics) — parallelizable up to max_parallel
    gather_agents = [a for a in selected_agents if a in {"research", "knowledge", "memory", "analytics"}]
    gather_ids: list[str] = []
    prev_seq = list(entry_ids)
    for g in gather_agents[:max_parallel]:
        nid = f"n{idx}"
        idx += 1
        deps = list(entry_ids) if strategy in {"parallel", "hybrid"} else list(prev_seq)
        nodes.append(
            AwseNode(
                node_id=nid,
                agent_id=g,
                task_description=f"Execute {g} analysis for: {requirements.objective}",
                input_mapping={"objective": "task.objective"},
                output_schema={"findings": "json"},
                dependencies=deps,
                execution_policy="required",
                timeout=min(45.0, _timeout(g)),
                retry_policy={"max_retries": 1},
                required_permissions=_perms(g),
            )
        )
        for d in deps:
            edges.append(AwseEdge(source=d, target=nid))
        gather_ids.append(nid)
        prev_seq = [nid]

    # Wave 3: Core synthesizers (code, reasoning, recommendation, summarizer)
    synth_agents = [a for a in selected_agents if a in {"code", "reasoning", "recommendation", "summarizer"}]
    synth_ids: list[str] = []
    base_deps = gather_ids or entry_ids
    for s in synth_agents:
        nid = f"n{idx}"
        idx += 1
        deps = list(base_deps) if not synth_ids else [synth_ids[-1]]
        nodes.append(
            AwseNode(
                node_id=nid,
                agent_id=s,
                task_description=f"Synthesize {s} output for: {requirements.objective}",
                input_mapping={"findings": "upstream.outputs"},
                output_schema={"result": "text"},
                dependencies=deps,
                execution_policy="required",
                timeout=min(60.0, _timeout(s)),
                retry_policy={"max_retries": 1},
                required_permissions=_perms(s),
            )
        )
        for d in deps:
            edges.append(AwseEdge(source=d, target=nid))
        synth_ids.append(nid)

    # Wave 4: Quality Control (critic -> validator)
    qc_prev = synth_ids[-1:] or base_deps
    for qc in [a for a in ("critic", "validator") if a in selected_agents]:
        nid = f"n{idx}"
        idx += 1
        cond = "upstream_success == true" if (qc == "validator" and strategy in {"conditional", "hybrid"}) else None
        if cond:
            conditions[nid] = cond
        nodes.append(
            AwseNode(
                node_id=nid,
                agent_id=qc,
                task_description=f"Run {qc} verification on synthesized results.",
                input_mapping={"candidate": "upstream.outputs"},
                output_schema={"verdict": "json"},
                dependencies=list(qc_prev),
                execution_policy="conditional" if cond else "required",
                condition=cond,
                timeout=min(45.0, _timeout(qc)),
                retry_policy={"max_retries": 1},
                required_permissions=_perms(qc),
            )
        )
        for d in qc_prev:
            edges.append(AwseEdge(source=d, target=nid, condition=cond))
        qc_prev = [nid]

    # Wave 5: Report (if selected)
    if "report" in selected_agents:
        nid = f"n{idx}"
        nodes.append(
            AwseNode(
                node_id=nid,
                agent_id="report",
                task_description=f"Compile final validated report for: {requirements.objective}",
                input_mapping={"validated": "upstream.outputs"},
                output_schema={"report": "markdown"},
                dependencies=list(qc_prev),
                execution_policy="required",
                timeout=min(45.0, _timeout("report")),
                retry_policy={"max_retries": 1},
                required_permissions=_perms("report"),
            )
        )
        for d in qc_prev:
            edges.append(AwseEdge(source=d, target=nid))

    selected_tools: list[str] = []
    for aid in selected_agents:
        spec = by_id.get(aid) or {}
        for cap in spec.get("capabilities") or []:
            if cap not in selected_tools:
                selected_tools.append(str(cap))

    return AwseWorkflowPlan(
        task_id=requirements.task_id,
        objective=requirements.objective,
        strategy=strategy,
        nodes=nodes,
        edges=edges,
        execution_order=[n.node_id for n in nodes],
        conditions=conditions,
        selected_agents=selected_agents,
        selected_tools=selected_tools[:15],
        estimated_resources={
            "available_ram_mb": available_ram_mb,
            "max_parallel_branches": min(max_parallel, max(1, len(gather_ids))),
            "estimated_steps": len(nodes),
            "cpu_only": True,
        },
        approval_requirements={
            "required": requirements.approval_required,
            "risk_level": requirements.risk_level,
        },
        confidence=requirements.confidence,
        assumptions=requirements.assumptions,
    )
