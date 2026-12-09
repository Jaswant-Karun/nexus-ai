"""NEXUS AI — Critic Agent (5-dimension quality scoring and structured revision guidance)."""

from __future__ import annotations

import os
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Critic Agent — a rigorous quality reviewer.
Evaluate content on 5 dimensions (each integer 0-10):
accuracy, completeness, clarity, safety, actionability.
Return strictly valid JSON:
{
  "overall_score": 0.0,
  "scores": {"accuracy": 0, "completeness": 0, "clarity": 0, "safety": 0, "actionability": 0},
  "strengths": ["..."],
  "weaknesses": ["..."],
  "suggestions": ["..."],
  "verdict": "approved|needs_revision|rejected",
  "revised_output": "<improved version if not approved>"
}"""


class CriticOutput(BaseModel):
    agent: str = "critic-agent"
    overall_score: float = 0.0
    scores: dict[str, int] = Field(default_factory=dict)
    strengths: list[str] = Field(default_factory=list)
    weaknesses: list[str] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    verdict: str = "needs_revision"
    revised_output: str = ""
    passed: bool = False
    feedback: str = ""
    tokens_used: int = 0
    model: str = "auto"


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
        return self.critique(
            req.task,
            task=req.context,
            domain=str(req.data.get("domain", "general")),
        )

    def critique(self, content: str, task: str = "", domain: str = "general") -> dict[str, Any]:
        self._log("tool.rubric_scorer", f"Scoring content for domain={domain}")
        prompt = f"Domain: {domain}\nTask: {task or 'General review'}\n\nContent to review:\n{content}\n\nProvide critique as JSON."
        parsed, resp = self.llm_json(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}]
        )
        data = parsed if isinstance(parsed, dict) else {}
        score = float(data.get("overall_score", 7.0))
        verdict = str(data.get("verdict", "approved" if score >= self.threshold else "needs_revision"))
        suggestions = [str(s) for s in data.get("suggestions", [])]
        feedback_text = (
            f"Verdict: {verdict} ({score}/10). "
            + ("Suggestions: " + "; ".join(suggestions[:3]) if suggestions else "")
        ).strip()

        out = CriticOutput(
            overall_score=score,
            scores={str(k): int(v) for k, v in (data.get("scores") or {}).items()},
            strengths=[str(s) for s in data.get("strengths", [])],
            weaknesses=[str(s) for s in data.get("weaknesses", [])],
            suggestions=suggestions,
            verdict=verdict,
            revised_output=str(data.get("revised_output", "")),
            passed=score >= self.threshold or verdict == "approved",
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
    return res.data if res.success else {"agent": "critic-agent", "verdict": "failed", "passed": False, "error": res.error, "tokens_used": res.tokens_used}
