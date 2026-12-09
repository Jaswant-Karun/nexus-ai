"""NEXUS AI — Reasoning Agent (CoT, ReAct, Tree-of-Thought, Socratic, Self-Consistency)."""

from __future__ import annotations

import os
import sys
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402


class Strategy(str, Enum):
    COT = "chain_of_thought"
    REACT = "react"
    SELF_CONSISTENCY = "self_consistency"
    SOCRATIC = "socratic"
    TREE = "tree_of_thought"


_SYS = {
    Strategy.COT: "Analyze step-by-step using explicit evidence and trade-offs. Label steps and end with CONCLUSION:",
    Strategy.REACT: "Analyze with Thought -> Action -> Observation steps. End with Final Answer:",
    Strategy.SOCRATIC: "Clarify assumptions through focused questions, then synthesize a clear answer.",
    Strategy.TREE: "Explore 3 alternative solution branches, weigh pros/cons, and select the strongest conclusion.",
    Strategy.SELF_CONSISTENCY: "Reason carefully from first principles and provide a well-justified answer.",
}


class ReasoningOutput(BaseModel):
    agent: str = "reasoning-agent"
    strategy: str
    question: str
    answer: str
    steps: list[dict[str, Any]] = Field(default_factory=list)
    alternatives: list[str] = Field(default_factory=list)
    conclusion: str = ""
    confidence: float = 0.85
    tokens_used: int = 0
    model: str = "auto"


class ReasoningAgent(BaseSpecializedAgent):
    agent_type = "reasoning"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("reasoning")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        ctx = [req.context] if req.context else (req.documents or None)
        s = Strategy(req.strategy) if req.strategy in Strategy._value2member_map_ else Strategy.COT
        return self.reason(req.task, context=ctx, strategy=s)

    def reason(
        self,
        question: str,
        context: list[str] | None = None,
        strategy: Strategy = Strategy.COT,
        n_paths: int = 3,
    ) -> dict[str, Any]:
        sys_p = _SYS.get(strategy, _SYS[Strategy.COT])
        ctx = "\n".join(context or [])
        msgs: list[dict[str, str]] = [{"role": "system", "content": sys_p}]
        if ctx:
            msgs.append({"role": "system", "content": f"Context:\n{ctx}"})
        msgs.append({"role": "user", "content": question})

        self._log("tool.strategy_selector", f"Executing reasoning strategy={strategy.value}")
        if strategy == Strategy.SELF_CONSISTENCY:
            answers, total, model = [], 0, self.model
            for _ in range(n_paths):
                resp = self.llm_chat(msgs, temperature=0.7)
                answers.append(resp.content)
                total += resp.total_tokens
                model = resp.model
            final = max(answers, key=len) if answers else ""
            return ReasoningOutput(
                strategy=strategy.value,
                question=question,
                answer=final,
                alternatives=answers,
                conclusion=final[-300:],
                tokens_used=total,
                model=model,
            ).model_dump()

        resp = self.llm_chat(msgs)
        ans = resp.content
        steps = [
            {"step": i + 1, "content": line.strip()}
            for i, line in enumerate(ans.split("\n"))
            if line.strip().lower().startswith("step")
        ]
        conclusion = next(
            (line for line in ans.split("\n") if "conclusion" in line.lower() or "final answer" in line.lower()),
            ans[-250:],
        )
        return ReasoningOutput(
            strategy=strategy.value,
            question=question,
            answer=ans,
            steps=steps,
            conclusion=conclusion,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def chain_of_thought(self, q: str, ctx: list[str] | None = None) -> dict[str, Any]:
        return self.reason(q, ctx, Strategy.COT)

    def react(self, q: str, ctx: list[str] | None = None) -> dict[str, Any]:
        return self.reason(q, ctx, Strategy.REACT)


def create_agent(spec: AgentSpec | None = None) -> ReasoningAgent:
    return ReasoningAgent(spec=spec)


def run(question: str, strategy: str = "chain_of_thought", context: list[str] | None = None) -> dict[str, Any]:
    res = create_agent().execute(
        AgentInput(task=question, strategy=strategy, documents=context or [])
    )
    return res.data if res.success else {"agent": "reasoning-agent", "question": question, "answer": "", "error": res.error}
