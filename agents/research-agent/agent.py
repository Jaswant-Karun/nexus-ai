"""NEXUS AI — Research Agent (multi-source synthesis, inline citations, follow-up generation)."""

from __future__ import annotations

import os
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Research Agent — a rigorous technical and market researcher.
Synthesize information across provided sources, cite inline [Source N], separate verified evidence from analysis, and clearly note assumptions or gaps."""


class ResearchOutput(BaseModel):
    agent: str = "research-agent"
    topic: str
    depth: str = "standard"
    research: str
    follow_ups: list[str] = Field(default_factory=list)
    source_count: int = 0
    tokens_used: int = 0
    model: str = "auto"


class ResearchAgent(BaseSpecializedAgent):
    agent_type = "research"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("research")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        srcs = (
            [{"content": d, "title": f"Source {i + 1}"} for i, d in enumerate(req.documents)]
            if req.documents
            else ([{"content": req.context, "title": "Provided Context"}] if req.context else None)
        )
        depth = str(req.data.get("depth", "standard"))
        return self.research(req.task, sources=srcs, depth=depth)

    def research(
        self,
        topic: str,
        sources: list[dict[str, Any]] | None = None,
        depth: str = "standard",
    ) -> dict[str, Any]:
        src_block = ""
        if sources:
            parts: list[str] = []
            for i, s in enumerate(sources[:8]):
                title = s.get("title", f"Source {i + 1}")
                text = str(s.get("content", s.get("text", "")))[:1500]
                parts.append(f"[Source {i + 1}] {title}\n{text}")
            src_block = "\n\n".join(parts)

        depth_inst = {
            "brief": "Provide a concise 2-3 paragraph synthesis.",
            "standard": "Provide a comprehensive structured synthesis.",
            "deep": "Provide an exhaustive technical synthesis with clear trade-offs and citations.",
        }.get(depth, "Provide a comprehensive structured synthesis.")

        msgs: list[dict[str, str]] = [{"role": "system", "content": f"{SYSTEM} {depth_inst}"}]
        if src_block:
            msgs.append({"role": "system", "content": f"Sources:\n{src_block}"})
        msgs.append({"role": "user", "content": f"Research: {topic}"})

        self._log("tool.source_synthesizer", f"Synthesizing depth={depth} sources={len(sources or [])}")
        resp = self.llm_chat(msgs)

        fq_resp = self.llm_chat(
            [{"role": "user", "content": f"List 4 concise follow-up research questions about '{topic}':\n{resp.content[:500]}"}],
            max_tokens=300,
        )
        follow_ups = [
            line.strip().lstrip("0123456789.-) ")
            for line in fq_resp.content.split("\n")
            if len(line.strip()) > 10
        ][:5]

        return ResearchOutput(
            topic=topic,
            depth=depth,
            research=resp.content,
            follow_ups=follow_ups,
            source_count=len(sources or []),
            tokens_used=resp.total_tokens + fq_resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def compare(self, topic: str, item_a: str, item_b: str) -> dict[str, Any]:
        resp = self.llm_chat(
            [{"role": "user", "content": f"Compare '{item_a}' vs '{item_b}' on: {topic}. Include similarities, differences, and verdict."}]
        )
        return {
            "agent": "research-agent",
            "comparison": resp.content,
            "tokens_used": resp.total_tokens,
            "model": resp.model,
        }


def create_agent(spec: AgentSpec | None = None) -> ResearchAgent:
    return ResearchAgent(spec=spec)


def run(topic: str, sources: list[dict[str, Any]] | None = None, depth: str = "standard") -> dict[str, Any]:
    docs = [str(s.get("content", s.get("text", ""))) for s in (sources or [])]
    res = create_agent().execute(AgentInput(task=topic, documents=docs, data={"depth": depth}))
    return res.data if res.success else {"agent": "research-agent", "topic": topic, "research": "", "error": res.error}
