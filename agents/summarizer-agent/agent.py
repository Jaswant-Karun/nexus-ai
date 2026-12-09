"""NEXUS AI — Summarizer Agent (stuff, map-reduce, refine, bullet, abstractive + keywords)."""

from __future__ import annotations

import os
import sys
import textwrap
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402


class Strategy(str, Enum):
    STUFF = "stuff"
    MAP_REDUCE = "map_reduce"
    REFINE = "refine"
    BULLET = "bullet"
    ABSTRACTIVE = "abstractive"


CHUNK = 6000


class SummarizerOutput(BaseModel):
    agent: str = "summarizer-agent"
    strategy: str
    summary: str
    keywords: list[str] = Field(default_factory=list)
    word_count: int = 0
    compression: float = 0.0
    tokens_used: int = 0
    model: str = "auto"


class SummarizerAgent(BaseSpecializedAgent):
    agent_type = "summarizer"

    def __init__(self, model: str | None = None, spec: AgentSpec | None = None) -> None:
        resolved_spec = spec or get_registered_agent("summarizer")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        s = Strategy(req.strategy) if req.strategy in Strategy._value2member_map_ else Strategy.ABSTRACTIVE
        max_words = int(req.data.get("max_words", 200))
        focus = str(req.data.get("focus", req.context))
        bullet_points = bool(req.data.get("bullet_points", s == Strategy.BULLET))
        return self.summarise(
            req.task,
            strategy=s,
            max_words=max_words,
            focus=focus,
            bullet_points=bullet_points,
        )

    def summarise(
        self,
        text: str,
        strategy: Strategy = Strategy.ABSTRACTIVE,
        max_words: int = 200,
        focus: str = "",
        bullet_points: bool = False,
    ) -> dict[str, Any]:
        clean = text.strip()
        if not clean:
            return SummarizerOutput(strategy=strategy.value, summary="").model_dump()

        focus_t = f" Focus on: {focus}." if focus else ""
        bp_t = " Use bullet points." if bullet_points else ""
        base = f"Summarize in {max_words} words or fewer.{focus_t}{bp_t}"

        self._log("tool.chunk_reducer", f"Summarizing {len(clean)} chars using strategy={strategy.value}")
        if strategy == Strategy.MAP_REDUCE:
            summary, tokens, used_model = self._map_reduce(clean, base)
        elif strategy == Strategy.REFINE:
            summary, tokens, used_model = self._refine(clean, base)
        elif strategy == Strategy.BULLET:
            resp = self.llm_chat([{"role": "user", "content": f"Summarize as numbered bullet points:\n{clean[:8000]}"}])
            summary, tokens, used_model = resp.content, resp.total_tokens, resp.model
        else:
            resp = self.llm_chat([{"role": "user", "content": f"{base}\n\nText:\n{clean[:8000]}"}])
            summary, tokens, used_model = resp.content, resp.total_tokens, resp.model

        kw_resp = self.llm_chat(
            [{"role": "user", "content": f"List up to 8 concise keywords comma-separated:\n{clean[:1500]}"}],
            max_tokens=120,
        )
        keywords = [k.strip() for k in kw_resp.content.split(",") if k.strip()][:8]

        return SummarizerOutput(
            strategy=strategy.value,
            summary=summary,
            keywords=keywords,
            word_count=len(summary.split()),
            compression=round(1 - len(summary.split()) / max(len(clean.split()), 1), 3),
            tokens_used=tokens + kw_resp.total_tokens,
            model=used_model,
        ).model_dump()

    def _map_reduce(self, text: str, instruction: str) -> tuple[str, int, str]:
        chunks = textwrap.wrap(text, CHUNK)
        partials: list[str] = []
        total = 0
        for c in chunks:
            r = self.llm_chat([{"role": "user", "content": f"Summarize briefly:\n{c}"}])
            partials.append(r.content)
            total += r.total_tokens
        final_resp = self.llm_chat(
            [{"role": "user", "content": f"{instruction}\n\nCombined:\n" + "\n\n".join(partials)}]
        )
        return final_resp.content, total + final_resp.total_tokens, final_resp.model

    def _refine(self, text: str, instruction: str) -> tuple[str, int, str]:
        chunks = textwrap.wrap(text, CHUNK)
        first = self.llm_chat([{"role": "user", "content": f"{instruction}\n\n{chunks[0]}"}])
        summary, total, model = first.content, first.total_tokens, first.model
        for c in chunks[1:]:
            r = self.llm_chat(
                [{"role": "user", "content": f"Refine summary with new context:\nSummary: {summary}\nNew: {c}"}]
            )
            summary = r.content
            total += r.total_tokens
            model = r.model
        return summary, total, model

    def batch(self, texts: list[str]) -> list[dict[str, Any]]:
        return [self.summarise(t) for t in texts]


def create_agent(spec: AgentSpec | None = None) -> SummarizerAgent:
    return SummarizerAgent(spec=spec)


def run(text: str, strategy: str = "abstractive", max_words: int = 200) -> dict[str, Any]:
    res = create_agent().execute(
        AgentInput(task=text, strategy=strategy, data={"max_words": max_words})
    )
    return res.data if res.success else {"agent": "summarizer-agent", "summary": "", "keywords": [], "error": res.error}
