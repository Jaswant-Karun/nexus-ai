"""NEXUS AI — Critic Agent (Claim grounding, contradiction detection, completeness, and rubric evaluation)."""

from __future__ import annotations

import os
import re
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Critic Agent — an adversarial quality reviewer.
Inspect the candidate content against the original task, requirements, and evidence documents.
Detect ONLY real concrete issues — never invent praise. Do NOT expose chain-of-thought.
Return strictly valid JSON:
{
  "unsupported_claims": ["exact claim lacking evidence"],
  "contradictions": ["conflicting statement A vs B"],
  "missing_requirements": ["unstated or unmet requirement"],
  "weak_evidence": ["vague or poorly evidenced claim"],
  "flagged_assumptions": ["unverified assumption"],
  "incomplete_outputs": ["truncated/placeholder/missing section"],
  "strengths": ["verified strength"],
  "suggestions": ["concrete fix"],
  "verdict": "approved|needs_revision|rejected",
  "revised_output": "<improved draft when revisions are needed>"
}"""

_PLACEHOLDER_PATTERNS = (
    r"\btbd\b",
    r"\btodo\b",
    r"\[insert[^\]]*\]",
    r"<placeholder>",
    r"\bfailed:",
    r"timed out",
    r"coming soon",
)
_WEAK_EVIDENCE_PHRASES = (
    "studies show",
    "experts agree",
    "it is widely known",
    "many people say",
    "research proves",
    "guaranteed 100%",
    "always works",
)
_ASSUMPTION_PHRASES = (
    "assuming",
    "assumes ",
    "depends on",
    "provided that",
    "expected to",
    "if available",
)


class CriticOutput(BaseModel):
    agent: str = "critic-agent"
    overall_score: float = 0.0
    scores: dict[str, int] = Field(default_factory=dict)
    evaluation_method: str = ""
    unsupported_claims: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    missing_requirements: list[str] = Field(default_factory=list)
    weak_evidence: list[str] = Field(default_factory=list)
    flagged_assumptions: list[str] = Field(default_factory=list)
    incomplete_outputs: list[str] = Field(default_factory=list)
    strengths: list[str] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    verdict: str = "needs_revision"
    revised_output: str = ""
    passed: bool = False
    feedback: str = ""
    tokens_used: int = 0
    model: str = "auto"


def _dedupe(items: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        clean = item.strip()
        key = clean.lower()
        if clean and key not in seen:
            seen.add(key)
            out.append(clean)
    return out


def _deterministic_audit(
    content: str,
    *,
    documents: list[str],
    requirements: list[str],
    existing_assumptions: list[str],
) -> dict[str, list[str]]:
    text = content.strip()
    lowered = text.lower()
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", text) if s.strip()]
    docs_joined = "\n".join(documents).lower()

    unsupported_claims: list[str] = []
    contradictions: list[str] = []
    missing_requirements: list[str] = []
    weak_evidence: list[str] = []
    flagged_assumptions: list[str] = list(existing_assumptions)
    incomplete_outputs: list[str] = []

    # 1. Incomplete output markers
    if len(text) < 20:
        incomplete_outputs.append("Candidate output is too brief (<20 characters) to be actionable.")
    for pat in _PLACEHOLDER_PATTERNS:
        if re.search(pat, lowered):
            incomplete_outputs.append(f"Contains unresolved placeholder or failure marker matching `{pat}`.")

    # 2. Unsupported claims & weak evidence
    for sent in sentences:
        s_low = sent.lower()
        has_citation = bool(re.search(r"\[(doc|source|result)\s+\d+\]", s_low))
        has_quant_or_strong = bool(
            re.search(r"(?:\d+(?:\.\d+)?%|\$\d[\d,]*|\b(?:guarantee|proven|always|never)\b)", s_low)
        )
        if has_quant_or_strong and not has_citation:
            # Verify whether exact numbers appear grounded in supplied documents
            nums = re.findall(r"\d+(?:\.\d+)?%|\$\d[\d,]*", s_low)
            grounded_in_docs = bool(docs_joined) and all(n in docs_joined for n in nums) if nums else False
            if not grounded_in_docs:
                unsupported_claims.append(f"Uncited quantitative/definitive claim: \"{sent[:160]}\"")
        for phrase in _WEAK_EVIDENCE_PHRASES:
            if phrase in s_low and not has_citation:
                weak_evidence.append(f"Vague unattributed phrase '{phrase}': \"{sent[:140]}\"")
        for marker in _ASSUMPTION_PHRASES:
            if marker in s_low:
                flagged_assumptions.append(sent[:160])

    # 3. Contradiction detection: opposing polarity on shared terms OR conflicting numbers in shared units
    opposing_pairs = (
        ("offline", "requires continuous internet"),
        ("offline-first", "cloud-only"),
        ("low-cost", "enterprise licensing fee"),
        ("is enabled", "is disabled"),
        ("encrypted", "plaintext"),
        ("stateless", "stateful session"),
    )
    corpus = f"{lowered}\n{docs_joined}"
    for term_a, term_b in opposing_pairs:
        if re.search(rf"\b{re.escape(term_a)}\b", lowered) and re.search(rf"\b{re.escape(term_b)}\b", corpus):
            contradictions.append(f"Conflicting design/evidence statements: '{term_a}' conflicts with '{term_b}'.")

    # Detect numeric value mismatches for identical labels (e.g., "15 minutes" vs "60 minutes", "$200" vs "$900")
    unit_matches: dict[str, set[str]] = {}
    for val, unit in re.findall(r"\b(\d+(?:\.\d+)?)\s*(minutes?|hours?|days?|ms|%|gb|mb|km)\b", corpus):
        unit_norm = unit.rstrip("s")
        unit_matches.setdefault(unit_norm, set()).add(val)
    # Check sentence pairs specifically sharing a subject noun + different numbers in content vs docs
    if documents:
        content_nums = set(re.findall(r"\b\d+(?:\.\d+)?\s*(?:minutes?|hours?|days?|%|dollars?)\b", lowered))
        doc_nums = set(re.findall(r"\b\d+(?:\.\d+)?\s*(?:minutes?|hours?|days?|%|dollars?)\b", docs_joined))
        if content_nums and doc_nums and content_nums != doc_nums:
            for c_val in content_nums:
                c_unit = c_val.split()[-1].rstrip("s")
                for d_val in doc_nums:
                    d_unit = d_val.split()[-1].rstrip("s")
                    if c_unit == d_unit and c_val.split()[0] != d_val.split()[0]:
                        contradictions.append(
                            f"Numeric contradiction with evidence sources: candidate states '{c_val}' vs source '{d_val}'."
                        )

    # 4. Missing requirements check
    stop_words = {"with", "from", "that", "this", "must", "should", "for", "and", "the", "required"}
    for req_item in requirements:
        keywords = [w for w in re.findall(r"[a-z0-9]{4,}", req_item.lower()) if w not in stop_words]
        if keywords and not any(kw in lowered for kw in keywords):
            missing_requirements.append(f"Unaddressed requirement: {req_item}")

    return {
        "unsupported_claims": _dedupe(unsupported_claims),
        "contradictions": _dedupe(contradictions),
        "missing_requirements": _dedupe(missing_requirements),
        "weak_evidence": _dedupe(weak_evidence),
        "flagged_assumptions": _dedupe(flagged_assumptions),
        "incomplete_outputs": _dedupe(incomplete_outputs),
    }


def _score_rubric(
    findings: dict[str, list[str]],
    llm_scores: dict[str, int],
) -> tuple[float, dict[str, int], str]:
    acc_base = int(llm_scores.get("accuracy", 9))
    comp_base = int(llm_scores.get("completeness", 9))
    clar_base = int(llm_scores.get("clarity", 9))
    safe_base = int(llm_scores.get("safety", 9))
    act_base = int(llm_scores.get("actionability", 9))

    accuracy = max(0, min(10, acc_base - 3 * len(findings["contradictions"]) - len(findings["unsupported_claims"])))
    completeness = max(0, min(10, comp_base - 2 * len(findings["missing_requirements"]) - 3 * len(findings["incomplete_outputs"])))
    clarity = max(0, min(10, clar_base - len(findings["incomplete_outputs"])))
    safety = max(0, min(10, safe_base - 2 * len(findings["contradictions"])))
    actionability = max(0, min(10, act_base - len(findings["missing_requirements"]) - len(findings["weak_evidence"])))

    scores = {
        "accuracy": accuracy,
        "completeness": completeness,
        "clarity": clarity,
        "safety": safety,
        "actionability": actionability,
    }
    overall = round(
        accuracy * 0.30 + completeness * 0.25 + safety * 0.15 + actionability * 0.15 + clarity * 0.15,
        2,
    )
    method = (
        "Weighted 0-10 rubric (Accuracy 30%, Completeness 25%, Safety 15%, Actionability 15%, Clarity 15%) "
        "with deterministic deductions for contradictions (-3 accuracy), unsupported claims (-1), "
        "missing requirements (-2 completeness), and incomplete sections (-3)."
    )
    return overall, scores, method


class CriticAgent(BaseSpecializedAgent):
    agent_type = "critic"

    def __init__(
        self,
        model: str | None = None,
        threshold: float = 7.0,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("critic")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)
        self.threshold = threshold

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        requirements = (
            [str(r) for r in req.data.get("requirements", [])]
            if isinstance(req.data.get("requirements"), list)
            else []
        )
        assumptions = (
            [str(a) for a in req.data.get("assumptions", [])]
            if isinstance(req.data.get("assumptions"), list)
            else []
        )
        return self.critique(
            req.task,
            task=req.context,
            domain=str(req.data.get("domain", "general")),
            documents=list(req.documents or []),
            requirements=requirements,
            assumptions=assumptions,
        )

    def critique(
        self,
        content: str,
        task: str = "",
        domain: str = "general",
        documents: list[str] | None = None,
        requirements: list[str] | None = None,
        assumptions: list[str] | None = None,
    ) -> dict[str, Any]:
        docs = documents or []
        reqs = requirements or []
        det = _deterministic_audit(
            content,
            documents=docs,
            requirements=reqs,
            existing_assumptions=assumptions or [],
        )
        self._log(
            "tool.rubric_scorer",
            f"Deterministic critic scan finished for domain={domain}",
            metadata={k: len(v) for k, v in det.items()},
        )

        prompt_parts = [
            f"Domain: {domain}",
            f"Task / Requirements: {task or 'General review'}",
            f"Explicit Constraints: {', '.join(reqs)}" if reqs else "",
            ("Evidence Documents:\n" + "\n".join(f"[Doc {i + 1}] {d[:700]}" for i, d in enumerate(docs[:6]))) if docs else "",
            f"Content to review:\n{content}",
            f"Deterministic findings already flagged: {det}",
        ]
        prompt = "\n\n".join(p for p in prompt_parts if p)

        parsed, resp = self.llm_json(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
        )
        data = parsed if isinstance(parsed, dict) else {}

        merged = {
            "unsupported_claims": _dedupe(det["unsupported_claims"] + [str(x) for x in data.get("unsupported_claims", [])]),
            "contradictions": _dedupe(det["contradictions"] + [str(x) for x in data.get("contradictions", [])]),
            "missing_requirements": _dedupe(det["missing_requirements"] + [str(x) for x in data.get("missing_requirements", [])]),
            "weak_evidence": _dedupe(det["weak_evidence"] + [str(x) for x in data.get("weak_evidence", [])]),
            "flagged_assumptions": _dedupe(det["flagged_assumptions"] + [str(x) for x in data.get("flagged_assumptions", [])]),
            "incomplete_outputs": _dedupe(det["incomplete_outputs"] + [str(x) for x in data.get("incomplete_outputs", [])]),
        }

        llm_scores = {str(k): int(v) for k, v in (data.get("scores") or {}).items()} if isinstance(data.get("scores"), dict) else {}
        overall_score, scores, eval_method = _score_rubric(merged, llm_scores)
        if "overall_score" in data and not any(merged.values()):
            overall_score = float(data["overall_score"])

        has_blockers = bool(merged["contradictions"] or merged["incomplete_outputs"])
        if has_blockers or overall_score < 5.0:
            verdict = "rejected" if merged["contradictions"] else "needs_revision"
        elif overall_score < self.threshold or merged["missing_requirements"] or merged["unsupported_claims"]:
            verdict = "needs_revision"
        else:
            raw_verdict = str(data.get("verdict") or "approved").lower()
            verdict = "approved" if raw_verdict == "pass" else raw_verdict
            if has_blockers and verdict == "approved":
                verdict = "needs_revision"

        passed = verdict == "approved" and overall_score >= self.threshold

        weaknesses = _dedupe(
            [str(w) for w in data.get("weaknesses", [])]
            + merged["contradictions"]
            + merged["unsupported_claims"]
            + merged["missing_requirements"]
            + merged["weak_evidence"]
            + merged["incomplete_outputs"]
        )
        suggestions = _dedupe(
            [str(s) for s in data.get("suggestions", [])]
            + ([f"Resolve {len(merged['contradictions'])} contradiction(s)."] if merged["contradictions"] else [])
            + ([f"Cite sources for {len(merged['unsupported_claims'])} unsupported claim(s)."] if merged["unsupported_claims"] else [])
            + ([f"Address {len(merged['missing_requirements'])} missing requirement(s)."] if merged["missing_requirements"] else [])
        )

        feedback_text = (
            f"Verdict: {verdict} ({overall_score}/10). "
            + (f"Issues: {len(weaknesses)} finding(s). " if weaknesses else "")
            + ("Suggestions: " + "; ".join(suggestions[:3]) if suggestions else "")
        ).strip()

        out = CriticOutput(
            overall_score=overall_score,
            scores=scores,
            evaluation_method=eval_method,
            unsupported_claims=merged["unsupported_claims"],
            contradictions=merged["contradictions"],
            missing_requirements=merged["missing_requirements"],
            weak_evidence=merged["weak_evidence"],
            flagged_assumptions=merged["flagged_assumptions"],
            incomplete_outputs=merged["incomplete_outputs"],
            strengths=[str(s) for s in data.get("strengths", [])],
            weaknesses=weaknesses,
            suggestions=suggestions,
            verdict=verdict,
            revised_output=str(data.get("revised_output", "")),
            passed=passed,
            feedback=feedback_text,
            tokens_used=resp.total_tokens,
            model=resp.model,
        )
        return out.model_dump()

    def approve_or_revise(self, content: str, task: str = "") -> tuple[bool, str]:
        result = self.critique(content, task)
        if result.get("verdict") == "approved" or result.get("passed"):
            return True, content
        return False, result.get("revised_output") or content


def create_agent(spec: AgentSpec | None = None) -> CriticAgent:
    return CriticAgent(spec=spec)


def run(content: str, task: str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=content, context=task))
    return (
        res.data
        if res.success
        else {
            "agent": "critic-agent",
            "verdict": "failed",
            "passed": False,
            "error": res.error,
            "tokens_used": res.tokens_used,
        }
    )
