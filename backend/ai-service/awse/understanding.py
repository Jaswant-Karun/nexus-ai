"""Confidence-aware Task Understanding Engine using NEXUS trained models + deterministic fallbacks."""

from __future__ import annotations

import re

from awse.schemas import TaskUnderstanding
from local_engine.task_models import TaskModelRegistry, get_task_model_registry

_INTENT_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(code|implement|refactor|debug|function|script|typescript|python|sql)\b", re.I), "code_generation"),
    (re.compile(r"\b(review|audit|vulnerability|security|inspect)\b", re.I), "code_review"),
    (re.compile(r"\b(report|pdf|feasibility|roadmap|proposal)\b", re.I), "report_generation"),
    (re.compile(r"\b(dataset|anomalies|telemetry|metrics|trends|kpi|statistics)\b", re.I), "data_analysis"),
    (re.compile(r"\b(compare|versus|vs|trade-?off|contrast)\b", re.I), "comparison"),
    (re.compile(r"\b(summarize|summary|tldr|condense)\b", re.I), "summarization"),
    (re.compile(r"\b(search|retrieve|knowledge|document|pdf|docx|memory)\b", re.I), "knowledge_retrieval"),
    (re.compile(r"\b(recommend|suggest|advise|which should)\b", re.I), "recommendation"),
    (re.compile(r"\b(plan|schedule|sprint|roadmap|milestone)\b", re.I), "planning"),
    (re.compile(r"\b(research|investigate|literature|study)\b", re.I), "research"),
    (re.compile(r"\b(analyze|analysis|examine|assess|evaluate)\b", re.I), "analysis"),
]

_DOMAIN_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(clinic|patient|health|medical|hipaa|hospital)\b", re.I), "healthcare"),
    (re.compile(r"\b(security|jwt|rbac|auth|owasp|vulnerability|encryption)\b", re.I), "cybersecurity"),
    (re.compile(r"\b(code|api|fastapi|react|next\.js|flutter|docker|postgres|sql)\b", re.I), "software_engineering"),
    (re.compile(r"\b(dataset|anomaly|anomalies|ml|model|classifier|ai|rag|vector)\b", re.I), "data_science"),
    (re.compile(r"\b(finance|revenue|budget|cost|pricing|churn|invoice)\b", re.I), "finance"),
    (re.compile(r"\b(business|startup|saas|market|strategy|enterprise)\b", re.I), "business"),
    (re.compile(r"\b(study|research|paper|benchmark|literature)\b", re.I), "research"),
]


def normalize_task_text(raw: str) -> str:
    return " ".join((raw or "").strip().split())


def understand_task(
    raw_request: str,
    *,
    registry: TaskModelRegistry | None = None,
    intent_threshold: float = 0.22,
    domain_threshold: float = 0.30,
) -> TaskUnderstanding:
    normalized = normalize_task_text(raw_request)
    reg = registry or get_task_model_registry()

    # 1. Intent classification with confidence-aware deterministic fallback
    intent_pred = reg.predict_intent(normalized, threshold=intent_threshold)
    intent = str(intent_pred["intent"])
    intent_conf = float(intent_pred["confidence"])
    intent_fb = False
    intent_fb_reason: str | None = None

    if intent == "unknown" or intent_conf < intent_threshold:
        matched = next((lbl for pat, lbl in _INTENT_RULES if pat.search(normalized)), None)
        if matched:
            intent = matched
            intent_fb = True
            intent_fb_reason = f"Classifier confidence {intent_conf:.2f} < {intent_threshold:.2f}; deterministic rule matched '{matched}'."
        else:
            intent = "UNKNOWN"
            intent_fb = True
            intent_fb_reason = f"Classifier confidence {intent_conf:.2f} < {intent_threshold:.2f} and no deterministic rule matched."

    # 2. Domain classification with confidence-aware fallback
    dom_pred = reg.predict_domain(normalized, threshold=domain_threshold)
    domains = [d for d in dom_pred["domains"] if d != "unknown"]
    dom_conf = max(dom_pred["probabilities"].values(), default=0.0)
    dom_fb = False
    dom_fb_reason: str | None = None

    if not domains:
        rule_domains = [lbl for pat, lbl in _DOMAIN_RULES if pat.search(normalized)]
        if rule_domains:
            domains = list(dict.fromkeys(rule_domains))
            dom_fb = True
            dom_fb_reason = f"Domain classifier below {domain_threshold:.2f}; deterministic keywords matched {domains}."
        else:
            domains = ["UNCLASSIFIED"]
            dom_fb = True
            dom_fb_reason = f"Domain classifier below {domain_threshold:.2f} and no domain keywords matched."

    # 3. Complexity estimation
    comp_pred = reg.assess_complexity(normalized)
    complexity = str(comp_pred["complexity"])
    if complexity not in {"simple", "moderate", "complex", "expert"}:
        complexity = "moderate"
    comp_conf = float(comp_pred["confidence"])

    expected_output = "structured_response"
    if re.search(r"\b(report|pdf|feasibility|audit)\b", normalized, re.I):
        expected_output = "structured_report"
    elif re.search(r"\b(code|function|script|sql|endpoint)\b", normalized, re.I):
        expected_output = "code_and_tests"
    elif re.search(r"\b(summary|summarize|tldr)\b", normalized, re.I):
        expected_output = "executive_summary"

    knowledge_needed = bool(re.search(r"\b(document|pdf|docx|csv|knowledge|memory|uploaded|stored|rag|search)\b", normalized, re.I))
    multi_agent = complexity in {"moderate", "complex", "expert"} or len(normalized.split()) > 10
    approval_required = bool(re.search(r"\b(delete|drop|production|deploy|approve|approval|financial|patient|hipaa)\b", normalized, re.I))

    return TaskUnderstanding(
        original_request=raw_request,
        normalized_request=normalized,
        objective=normalized[:240],
        intent=intent,
        intent_confidence=round(intent_conf, 4),
        intent_fallback_used=intent_fb,
        intent_fallback_reason=intent_fb_reason,
        domain=domains,
        domain_confidence=round(float(dom_conf), 4),
        domain_fallback_used=dom_fb,
        domain_fallback_reason=dom_fb_reason,
        complexity=complexity,  # type: ignore[arg-type]
        complexity_confidence=round(comp_conf, 4),
        expected_output=expected_output,
        knowledge_retrieval_needed=knowledge_needed,
        multi_agent_needed=multi_agent,
        approval_required=approval_required,
        local_llm_used=False,
    )
