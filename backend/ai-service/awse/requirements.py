"""Deterministic Requirement Extraction Engine for AWSE."""

from __future__ import annotations

import re

from awse.schemas import ExtractedRequirements, TaskUnderstanding

_CAPABILITY_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(dataset|anomalies|trends|metrics|kpi|csv|statistics|analyze)\b", re.I), "data_analysis"),
    (re.compile(r"\b(code|python|typescript|sql|api|debug|refactor|test)\b", re.I), "code_generation"),
    (re.compile(r"\b(research|investigate|study|literature|benchmark)\b", re.I), "research"),
    (re.compile(r"\b(document|pdf|knowledge|rag|retrieve|search)\b", re.I), "knowledge_retrieval"),
    (re.compile(r"\b(memory|recall|preferences|history)\b", re.I), "memory_lookup"),
    (re.compile(r"\b(recommend|compare|trade-?off|option|strategy)\b", re.I), "recommendation"),
    (re.compile(r"\b(summarize|summary|condense)\b", re.I), "summarization"),
    (re.compile(r"\b(report|pdf|executive|audit)\b", re.I), "report_generation"),
]

_CONSTRAINT_RE = re.compile(
    r"\b(low-cost|offline|cpu|16\s*gb|privacy|hipaa|gdpr|rbac|budget|without\s+\w+|under\s+\w+)\b",
    re.I,
)


def extract_requirements(
    understanding: TaskUnderstanding,
    *,
    explicit_constraints: list[str] | None = None,
) -> ExtractedRequirements:
    text = understanding.normalized_request
    caps: list[str] = ["planning", "reasoning"]

    for pat, cap in _CAPABILITY_RULES:
        if pat.search(text) and cap not in caps:
            caps.append(cap)

    if understanding.knowledge_retrieval_needed and "knowledge_retrieval" not in caps:
        caps.append("knowledge_retrieval")
    if understanding.expected_output == "structured_report" and "report_generation" not in caps:
        caps.append("report_generation")

    # Always include critic & validator for moderate+ or multi-agent tasks
    if understanding.complexity in {"moderate", "complex", "expert"} or len(caps) >= 3:
        for qc in ("review", "validation"):
            if qc not in caps:
                caps.append(qc)

    extracted_constraints = list(dict.fromkeys([m.group(0) for m in _CONSTRAINT_RE.finditer(text)]))
    if explicit_constraints:
        for c in explicit_constraints:
            cleaned = c.strip()
            if cleaned and cleaned not in extracted_constraints:
                extracted_constraints.append(cleaned)

    risk_level = "low"
    if understanding.approval_required or "healthcare" in understanding.domain or "cybersecurity" in understanding.domain:
        risk_level = "high" if understanding.complexity in {"complex", "expert"} else "medium"

    assumptions: list[str] = []
    if not understanding.local_llm_used:
        assumptions.append("Local GGUF neural model not loaded; deterministic + trained classifier planning active.")
    if understanding.intent_fallback_used and understanding.intent_fallback_reason:
        assumptions.append(understanding.intent_fallback_reason)
    if understanding.domain_fallback_used and understanding.domain_fallback_reason:
        assumptions.append(understanding.domain_fallback_reason)

    knowledge_reqs = ["local_qdrant_rag"] if understanding.knowledge_retrieval_needed else []
    dependencies = ["planner->specialists", "specialists->validator"] if len(caps) > 2 else ["planner->validator"]

    return ExtractedRequirements(
        task_id=understanding.task_id,
        objective=understanding.objective,
        intent=understanding.intent,
        domain=understanding.domain,
        complexity=understanding.complexity,
        expected_output=understanding.expected_output,
        required_capabilities=caps,
        required_agents=[],
        required_tools=[],
        knowledge_requirements=knowledge_reqs,
        constraints=extracted_constraints,
        dependencies=dependencies,
        risk_level=risk_level,  # type: ignore[arg-type]
        approval_required=understanding.approval_required,
        confidence=round((understanding.intent_confidence + understanding.complexity_confidence) / 2.0, 4),
        assumptions=assumptions,
    )
