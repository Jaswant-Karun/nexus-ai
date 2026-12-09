"""NEXUS AI — Validator Agent (deterministic JSON Schema + LLM factual/safety verification)."""

from __future__ import annotations

import json
import os
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Validator Agent.
Validate content for: factual accuracy, hallucination risks, safety compliance, completeness, and schema compliance.
Return ONLY valid JSON:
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


class ValidatorOutput(BaseModel):
    agent: str = "validator-agent"
    valid: bool = True
    confidence: float = 0.85
    issues: list[dict[str, Any]] = Field(default_factory=list)
    safe: bool = True
    hallucinations_detected: bool = False
    score: int = 80
    verdict: str = "pass"
    passed: bool = True
    feedback: str = ""
    answer: str = ""
    tokens_used: int = 0
    model: str = "auto"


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
        schema = req.data.get("schema") if isinstance(req.data, dict) else None
        return self.validate(req.task, task=req.context, schema=schema if isinstance(schema, dict) else None, context=req.context)

    def validate(
        self,
        content: str,
        task: str = "",
        schema: dict[str, Any] | None = None,
        context: str = "",
    ) -> dict[str, Any]:
        if schema:
            schema_check = self.validate_json(content, schema)
            if not schema_check.get("valid"):
                self._log("tool.schema_validator", "JSON schema check failed", level="WARNING", metadata=schema_check)
                return {
                    **schema_check,
                    "score": 0,
                    "safe": True,
                    "confidence": 1.0,
                    "feedback": f"Schema validation failed: {schema_check.get('error') or schema_check.get('missing_keys')}",
                    "answer": f"FAIL: {schema_check.get('error') or schema_check.get('missing_keys')}",
                }

        parts = [
            f"Task: {task}" if task else "",
            f"Context: {context}" if context else "",
            f"Schema: {json.dumps(schema)}" if schema else "",
            f"Content:\n{content}",
        ]
        user_msg = "\n".join(p for p in parts if p)
        self._log("tool.safety_verifier", "Running factual and safety validation")
        parsed, resp = self.llm_json(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user_msg}]
        )
        data = parsed if isinstance(parsed, dict) else {}
        score = int(data.get("score", 75))
        verdict = str(data.get("verdict", "pass" if score >= self.threshold else "fail"))
        feedback = str(data.get("feedback", ""))
        passed = score >= self.threshold and verdict != "fail"

        return ValidatorOutput(
            valid=bool(data.get("valid", passed)),
            confidence=float(data.get("confidence", 0.85)),
            issues=[dict(i) for i in data.get("issues", []) if isinstance(i, dict)],
            safe=bool(data.get("safe", True)),
            hallucinations_detected=bool(data.get("hallucinations_detected", False)),
            score=score,
            verdict=verdict,
            passed=passed,
            feedback=feedback,
            answer=f"Verdict: {verdict.upper()} ({score}/100) — {feedback}",
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def validate_json(self, text: str, schema: dict[str, Any]) -> dict[str, Any]:
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as e:
            return {"valid": False, "error": str(e), "agent": "validator-agent", "verdict": "fail", "passed": False}
        missing = [k for k in schema.get("required", []) if k not in parsed]
        if missing:
            return {"valid": False, "missing_keys": missing, "verdict": "fail", "passed": False, "agent": "validator-agent"}
        return {"valid": True, "verdict": "pass", "passed": True, "parsed": parsed, "agent": "validator-agent"}


def create_agent(spec: AgentSpec | None = None) -> ValidatorAgent:
    return ValidatorAgent(spec=spec)


def run(content: str, task: str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=content, context=task))
    return res.data if res.success else {"agent": "validator-agent", "valid": False, "passed": False, "verdict": "fail", "error": res.error}
