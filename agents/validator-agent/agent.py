"""NEXUS AI — Validator Agent (schema, section, citation, workflow completion, and arithmetic checks + LLM verification)."""

from __future__ import annotations

import json
import os
import re
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Validator Agent.
Validate content for: factual consistency, hallucination risks, safety compliance, and completeness.
Do NOT expose chain-of-thought. Return ONLY valid JSON:
{
  "valid": true,
  "confidence": 0.9,
  "issues": [{"type": "...", "description": "...", "severity": "low|medium|high"}],
  "safe": true,
  "hallucinations_detected": false,
  "score": 85,
  "verdict": "pass|warn|fail",
  "feedback": "brief actionable feedback"
}"""


class ValidationCheck(BaseModel):
    check: str
    passed: bool
    status: str  # pass | warn | fail
    detail: str


class ValidatorOutput(BaseModel):
    agent: str = "validator-agent"
    valid: bool = True
    confidence: float = 0.85
    evaluation_method: str = ""
    checks: list[dict[str, Any]] = Field(default_factory=list)
    issues: list[dict[str, Any]] = Field(default_factory=list)
    schema_errors: list[str] = Field(default_factory=list)
    missing_sections: list[str] = Field(default_factory=list)
    citation_issues: list[str] = Field(default_factory=list)
    numerical_issues: list[str] = Field(default_factory=list)
    missing_or_failed_agents: list[str] = Field(default_factory=list)
    safe: bool = True
    hallucinations_detected: bool = False
    score: int = 80
    verdict: str = "pass"
    passed: bool = True
    feedback: str = ""
    answer: str = ""
    tokens_used: int = 0
    model: str = "auto"


def _check_json_schema(parsed: Any, schema: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    if not isinstance(parsed, dict):
        return ["Expected JSON object root matching output schema."]
    for key in schema.get("required", []):
        if key not in parsed or parsed[key] is None or (isinstance(parsed[key], str) and not parsed[key].strip()):
            errors.append(f"Missing or empty required field '{key}'.")
    type_map = {
        "string": str,
        "integer": int,
        "number": (int, float),
        "boolean": bool,
        "array": list,
        "object": dict,
    }
    props = schema.get("properties")
    if isinstance(props, dict):
        for field_name, field_spec in props.items():
            if field_name not in parsed or not isinstance(field_spec, dict):
                continue
            expected = field_spec.get("type")
            py_type = type_map.get(str(expected))
            if py_type and parsed[field_name] is not None:
                # In Python bool is subclass of int; guard integer/number against bool
                if expected in ("integer", "number") and isinstance(parsed[field_name], bool):
                    errors.append(f"Field '{field_name}' expected {expected}, got boolean.")
                elif not isinstance(parsed[field_name], py_type):
                    errors.append(
                        f"Field '{field_name}' expected {expected}, got {type(parsed[field_name]).__name__}."
                    )
    return errors


def _check_numerical_expressions(text: str) -> list[str]:
    issues: list[str] = []
    # 1. Explicit arithmetic equations: e.g. "10 + 20 = 35", "100 - 30 = 60", "5 * 4 = 25"
    for a_str, op, b_str, claimed_str in re.findall(
        r"(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)\s*=\s*(-?\d+(?:\.\d+)?)", text
    ):
        a, b, claimed = float(a_str), float(b_str), float(claimed_str)
        if op == "+":
            actual = a + b
        elif op == "-":
            actual = a - b
        elif op == "*":
            actual = a * b
        else:
            if b == 0:
                issues.append(f"Division by zero in expression '{a_str} / 0 = {claimed_str}'.")
                continue
            actual = a / b
        if abs(actual - claimed) > max(0.05, 0.01 * abs(actual)):
            issues.append(f"Calculation mismatch: {a_str} {op} {b_str} equals {actual:g}, not {claimed_str}.")

    # 2. Percentage statements: "50% of 200 = 80" or "2/4 = 75%"
    for pct_str, base_str, claimed_str in re.findall(
        r"(\d+(?:\.\d+)?)%\s+of\s+(-?\d+(?:\.\d+)?)\s*(?:=|is|equals)\s*(-?\d+(?:\.\d+)?)",
        text,
        flags=re.IGNORECASE,
    ):
        expected = (float(pct_str) / 100.0) * float(base_str)
        claimed = float(claimed_str)
        if abs(expected - claimed) > max(0.05, 0.01 * abs(expected)):
            issues.append(
                f"Percentage mismatch: {pct_str}% of {base_str} is {expected:g}, not {claimed_str}."
            )

    for num_str, den_str, pct_str in re.findall(
        r"\b(\d+)\s*/\s*(\d+)\s*(?:=|is|equals)\s*(\d+(?:\.\d+)?)%",
        text,
        flags=re.IGNORECASE,
    ):
        den = float(den_str)
        if den > 0:
            expected_pct = (float(num_str) / den) * 100.0
            claimed_pct = float(pct_str)
            if abs(expected_pct - claimed_pct) > 1.0:
                issues.append(
                    f"Ratio percentage mismatch: {num_str}/{den_str} is {expected_pct:.1f}%, not {claimed_pct}%."
                )

    return issues


class ValidatorAgent(BaseSpecializedAgent):
    agent_type = "validator"

    def __init__(
        self,
        model: str | None = None,
        threshold: int = 70,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("validator")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)
        self.threshold = threshold

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        data = req.data if isinstance(req.data, dict) else {}
        schema = data.get("schema") if isinstance(data.get("schema"), dict) else None
        req_sections = (
            [str(s) for s in data.get("required_sections", [])]
            if isinstance(data.get("required_sections"), list)
            else None
        )
        sources_meta = (
            [dict(s) for s in data.get("sources_metadata", []) if isinstance(s, dict)]
            if isinstance(data.get("sources_metadata"), list)
            else None
        )
        wf_state = (
            dict(data.get("workflow_state"))
            if isinstance(data.get("workflow_state"), dict)
            else None
        )
        return self.validate(
            req.task,
            task=req.context,
            schema=schema,
            context=req.context,
            documents=list(req.documents or []),
            required_sections=req_sections,
            sources_metadata=sources_meta,
            workflow_state=wf_state,
        )

    def validate(
        self,
        content: str,
        task: str = "",
        schema: dict[str, Any] | None = None,
        context: str = "",
        documents: list[str] | None = None,
        required_sections: list[str] | None = None,
        sources_metadata: list[dict[str, Any]] | None = None,
        workflow_state: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        checks: list[ValidationCheck] = []
        issues: list[dict[str, Any]] = []
        schema_errors: list[str] = []
        missing_sections: list[str] = []
        citation_issues: list[str] = []
        numerical_issues: list[str] = []
        missing_or_failed_agents: list[str] = []

        # 1. Schema validation (deterministic)
        if schema:
            schema_check = self.validate_json(content, schema)
            if not schema_check.get("valid"):
                errs = schema_check.get("errors") or [
                    str(schema_check.get("error") or f"Missing keys: {schema_check.get('missing_keys')}")
                ]
                schema_errors.extend(errs)
                checks.append(
                    ValidationCheck(
                        check="schema_validation",
                        passed=False,
                        status="fail",
                        detail="; ".join(errs),
                    )
                )
                for e in errs:
                    issues.append({"type": "schema", "description": e, "severity": "high"})
                self._log("tool.schema_validator", "JSON schema check failed", level="WARNING", metadata=schema_check)
                return ValidatorOutput(
                    valid=False,
                    confidence=1.0,
                    evaluation_method="Deterministic JSON Schema contract validation",
                    checks=[c.model_dump() for c in checks],
                    issues=issues,
                    schema_errors=schema_errors,
                    safe=True,
                    hallucinations_detected=False,
                    score=0,
                    verdict="fail",
                    passed=False,
                    feedback=f"Schema validation failed: {schema_check.get('error') or schema_check.get('missing_keys') or errs}",
                    answer=f"FAIL: {schema_check.get('error') or schema_check.get('missing_keys') or errs}",
                ).model_dump()
            checks.append(
                ValidationCheck(
                    check="schema_validation",
                    passed=True,
                    status="pass",
                    detail="All required schema fields and types verified.",
                )
            )

        # 2. Required sections check
        lowered = content.lower()
        if required_sections:
            for sec in required_sections:
                if sec.strip().lower() not in lowered:
                    missing_sections.append(sec)
            checks.append(
                ValidationCheck(
                    check="required_sections",
                    passed=len(missing_sections) == 0,
                    status="pass" if not missing_sections else "warn",
                    detail="All required sections present."
                    if not missing_sections
                    else f"Missing sections: {', '.join(missing_sections)}",
                )
            )
            for m in missing_sections:
                issues.append({"type": "missing_section", "description": f"Missing required section '{m}'.", "severity": "medium"})

        # 3. Citations & source metadata check
        docs = documents or []
        meta = sources_metadata or []
        available_sources = max(len(docs), len(meta))
        doc_refs = [int(n) for n in re.findall(r"\[doc\s+(\d+)\]", content, flags=re.IGNORECASE)]
        source_refs = [int(n) for n in re.findall(r"\[(?:source|result)\s+(\d+)\]", content, flags=re.IGNORECASE)]
        if doc_refs:
            bad_doc_refs = sorted({n for n in doc_refs if n < 1 or n > len(docs)})
            if len(docs) == 0:
                citation_issues.append(f"Document citations {sorted(set(doc_refs))} present but zero documents were supplied.")
            elif bad_doc_refs:
                citation_issues.append(f"Out-of-range document citation(s) {bad_doc_refs}; only {len(docs)} document(s) exist.")
        if source_refs:
            bad_src_refs = sorted({n for n in source_refs if n < 1 or (available_sources > 0 and n > available_sources)})
            if available_sources == 0:
                citation_issues.append(f"Source citations {sorted(set(source_refs))} present but zero source metadata/documents were supplied.")
            elif bad_src_refs:
                citation_issues.append(f"Out-of-range citation reference(s) {bad_src_refs}; only {available_sources} source(s) exist.")
        if not doc_refs and not source_refs and available_sources > 0:
            citation_issues.append(f"{available_sources} source document(s) provided but output contains zero inline source citations.")

        checks.append(
            ValidationCheck(
                check="citation_integrity",
                passed=len(citation_issues) == 0,
                status="pass" if not citation_issues else "warn",
                detail="Citations aligned with source metadata." if not citation_issues else "; ".join(citation_issues),
            )
        )
        for ci in citation_issues:
            issues.append({"type": "citation", "description": ci, "severity": "medium"})

        # 4. Workflow completion & missing/failed agent outputs check
        if workflow_state:
            total_nodes = int(workflow_state.get("total_nodes", 0))
            completed = [str(x) for x in workflow_state.get("completed_nodes", [])]
            failed = [str(x) for x in workflow_state.get("failed_nodes", [])]
            agent_outputs = workflow_state.get("agent_outputs", {})
            for fid in failed:
                missing_or_failed_agents.append(f"Failed node: {fid}")
            if isinstance(agent_outputs, dict):
                for agent_name, out_val in agent_outputs.items():
                    if not str(out_val or "").strip() or str(out_val).strip().startswith("Failed:"):
                        missing_or_failed_agents.append(f"Missing/failed output from '{agent_name}'")
            if total_nodes > 0 and len(completed) < total_nodes and not missing_or_failed_agents:
                missing_or_failed_agents.append(
                    f"Incomplete workflow: {len(completed)}/{total_nodes} nodes completed."
                )
            wf_ok = len(missing_or_failed_agents) == 0
            checks.append(
                ValidationCheck(
                    check="workflow_completion",
                    passed=wf_ok,
                    status="pass" if wf_ok else "fail",
                    detail=f"{len(completed)}/{total_nodes} nodes verified complete."
                    if wf_ok
                    else "; ".join(missing_or_failed_agents),
                )
            )
            for mf in missing_or_failed_agents:
                issues.append({"type": "workflow_incomplete", "description": mf, "severity": "high"})

        # 5. Numerical calculation consistency
        numerical_issues.extend(_check_numerical_expressions(content))
        checks.append(
            ValidationCheck(
                check="numerical_consistency",
                passed=len(numerical_issues) == 0,
                status="pass" if not numerical_issues else "fail",
                detail="No arithmetic inconsistencies found."
                if not numerical_issues
                else "; ".join(numerical_issues),
            )
        )
        for ni in numerical_issues:
            issues.append({"type": "calculation", "description": ni, "severity": "high"})

        # 6. LLM factual & safety verification
        parts = [
            f"Task: {task}" if task else "",
            f"Context: {context}" if context else "",
            f"Deterministic checks summary: {[c.model_dump() for c in checks]}",
            f"Content:\n{content}",
        ]
        user_msg = "\n".join(p for p in parts if p)
        self._log("tool.safety_verifier", "Running factual, structural, and safety validation")

        llm_score = 90
        llm_safe = True
        llm_hallucinations = False
        llm_feedback = ""
        tokens_used = 0
        used_model = "deterministic"

        try:
            parsed, resp = self.llm_json(
                [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user_msg}]
            )
            data = parsed if isinstance(parsed, dict) else {}
            llm_score = int(data.get("score", 88))
            llm_safe = bool(data.get("safe", True))
            llm_hallucinations = bool(data.get("hallucinations_detected", False))
            llm_feedback = str(data.get("feedback", ""))
            tokens_used = resp.total_tokens
            used_model = resp.model
            for it in data.get("issues", []):
                if isinstance(it, dict):
                    issues.append(it)
            checks.append(
                ValidationCheck(
                    check="factual_and_safety_verification",
                    passed=llm_safe and not llm_hallucinations,
                    status="pass" if (llm_safe and not llm_hallucinations) else "fail",
                    detail=llm_feedback or "LLM safety & factual pass",
                )
            )
        except Exception as exc:
            # If deterministic checks already detected hard failures, still report deterministic structured result!
            if not (schema_errors or numerical_issues or missing_or_failed_agents or citation_issues or missing_sections):
                raise exc
            checks.append(
                ValidationCheck(
                    check="factual_and_safety_verification",
                    passed=False,
                    status="warn",
                    detail=f"LLM verifier skipped after deterministic check failure: {exc}",
                )
            )

        # Calculate final explicit score
        penalty = (
            35 * len(schema_errors)
            + 25 * len(numerical_issues)
            + 20 * len(missing_or_failed_agents)
            + 12 * len(citation_issues)
            + 10 * len(missing_sections)
            + (30 if (not llm_safe or llm_hallucinations) else 0)
        )
        final_score = max(0, min(100, llm_score - penalty))

        has_hard_fail = bool(
            schema_errors
            or numerical_issues
            or missing_or_failed_agents
            or not llm_safe
            or llm_hallucinations
        )
        if has_hard_fail or final_score < self.threshold:
            verdict = "fail"
        elif citation_issues or missing_sections:
            verdict = "warn"
        else:
            verdict = "pass"

        passed = verdict == "pass" and final_score >= self.threshold
        eval_method = (
            "Explicit validation starting from factual verifier score minus deterministic penalties: "
            "schema errors (-35), calculation errors (-25), failed/missing agents (-20), "
            "citation mismatches (-12), missing sections (-10), safety/hallucination (-30)."
        )
        summary_feedback = llm_feedback or (
            "; ".join(
                schema_errors + numerical_issues + missing_or_failed_agents + citation_issues + [f"Missing {s}" for s in missing_sections]
            )
            or "All schema, section, citation, workflow, and numerical checks passed."
        )

        return ValidatorOutput(
            valid=not has_hard_fail and final_score >= self.threshold,
            confidence=round(min(0.99, max(0.3, final_score / 100.0)), 2),
            evaluation_method=eval_method,
            checks=[c.model_dump() for c in checks],
            issues=issues,
            schema_errors=schema_errors,
            missing_sections=missing_sections,
            citation_issues=citation_issues,
            numerical_issues=numerical_issues,
            missing_or_failed_agents=missing_or_failed_agents,
            safe=llm_safe,
            hallucinations_detected=llm_hallucinations,
            score=final_score,
            verdict=verdict,
            passed=passed,
            feedback=summary_feedback,
            answer=f"Verdict: {verdict.upper()} ({final_score}/100) — {summary_feedback}",
            tokens_used=tokens_used,
            model=used_model,
        ).model_dump()

    def validate_json(self, text: str, schema: dict[str, Any]) -> dict[str, Any]:
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as e:
            return {
                "valid": False,
                "error": str(e),
                "errors": [f"Invalid JSON: {e}"],
                "agent": "validator-agent",
                "verdict": "fail",
                "passed": False,
            }
        errors = _check_json_schema(parsed, schema)
        if errors:
            missing = [k for k in schema.get("required", []) if not isinstance(parsed, dict) or k not in parsed]
            return {
                "valid": False,
                "missing_keys": missing,
                "errors": errors,
                "verdict": "fail",
                "passed": False,
                "agent": "validator-agent",
            }
        return {"valid": True, "verdict": "pass", "passed": True, "parsed": parsed, "agent": "validator-agent"}


def create_agent(spec: AgentSpec | None = None) -> ValidatorAgent:
    return ValidatorAgent(spec=spec)


def run(content: str, task: str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=content, context=task))
    return (
        res.data
        if res.success
        else {"agent": "validator-agent", "valid": False, "passed": False, "verdict": "fail", "error": res.error}
    )
