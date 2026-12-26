"""Measurable rule-based Workflow Plan Quality Evaluation."""

from __future__ import annotations

from awse.schemas import (
    AwseWorkflowPlan,
    ExtractedRequirements,
    ValidationReport,
    WorkflowQualityEvaluation,
)


def evaluate_plan_quality(
    *,
    requirements: ExtractedRequirements,
    plan: AwseWorkflowPlan,
    validation: ValidationReport,
) -> WorkflowQualityEvaluation:
    selected = set(plan.selected_agents)
    cap_cov = 1.0 if len(selected) >= max(1, len(requirements.required_capabilities) // 2) else 0.6
    dep_ok = 1.0 if validation.valid else 0.0
    agent_rel = round(min(1.0, len(selected) / max(1, len(plan.nodes))), 3)
    res_feas = 1.0 if float(plan.estimated_resources.get("available_ram_mb", 2048)) >= 512.0 else 0.4
    exec_safety = 1.0 if validation.valid and len(plan.nodes) <= 10 else 0.3

    missing_val: list[str] = []
    if "validator" not in selected:
        missing_val.append("validator")
    if requirements.complexity in {"complex", "expert"} and "critic" not in selected:
        missing_val.append("critic")

    out_comp = 1.0 if not missing_val else 0.7
    seen_agents: list[str] = []
    redundant: list[str] = []
    for n in plan.nodes:
        if n.agent_id in seen_agents and n.agent_id not in redundant:
            redundant.append(n.agent_id)
        seen_agents.append(n.agent_id)

    overall = round((cap_cov + dep_ok + agent_rel + res_feas + exec_safety + out_comp) / 6.0, 4)
    return WorkflowQualityEvaluation(
        capability_coverage=cap_cov,
        dependency_correctness=dep_ok,
        agent_relevance=agent_rel,
        resource_feasibility=res_feas,
        execution_safety=exec_safety,
        output_completeness=out_comp,
        redundant_agents=redundant,
        missing_validation_steps=missing_val,
        overall_score=overall,
    )
