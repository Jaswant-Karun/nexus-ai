"""User-readable Explainability Builder (no hidden chain-of-thought exposed)."""

from __future__ import annotations

from awse.schemas import (
    AwseExplanation,
    AwseWorkflowPlan,
    CapabilityMatch,
    ExtractedRequirements,
    TaskUnderstanding,
    ValidationReport,
)


def build_explanation(
    *,
    understanding: TaskUnderstanding,
    requirements: ExtractedRequirements,
    matches: list[CapabilityMatch],
    plan: AwseWorkflowPlan,
    validation: ValidationReport,
    execution_status: str = "planned",
) -> AwseExplanation:
    fallback_reasons: list[str] = []
    if understanding.intent_fallback_used and understanding.intent_fallback_reason:
        fallback_reasons.append(understanding.intent_fallback_reason)
    if understanding.domain_fallback_used and understanding.domain_fallback_reason:
        fallback_reasons.append(understanding.domain_fallback_reason)

    interpretation = (
        f"Interpreted request as '{understanding.intent}' across domain(s) {understanding.domain} "
        f"with '{understanding.complexity}' complexity, producing '{understanding.expected_output}'."
    )

    return AwseExplanation(
        workflow_id=plan.workflow_id,
        task_interpretation=interpretation,
        intent=understanding.intent,
        domain=understanding.domain,
        complexity=understanding.complexity,
        selected_agents=[m for m in matches if m.selected],
        strategy=plan.strategy,
        dependencies=[f"{e.source}->{e.target}" for e in plan.edges],
        constraints=requirements.constraints,
        assumptions=requirements.assumptions,
        confidence=plan.confidence,
        validation_result=validation,
        fallback_reasons=fallback_reasons,
        execution_status=execution_status,
    )
