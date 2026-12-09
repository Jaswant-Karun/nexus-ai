"""NEXUS AI — Report Agent (executive Markdown reports & structured key insights)."""

from __future__ import annotations

import json
import os
import sys
from typing import Any

from pydantic import BaseModel

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Report Agent — a senior executive analyst.
Generate comprehensive, well-structured reports containing Executive Summary, Key Findings, Detailed Analysis, Risks & Challenges, and Actionable Recommendations.
Use clean Markdown headings (##), concise bullet points, **bold** callouts, and structured tables."""


class ReportOutput(BaseModel):
    agent: str = "report-agent"
    title: str
    content: str
    format: str = "markdown"
    word_count: int = 0
    tokens_used: int = 0
    model: str = "auto"


class ReportAgent(BaseSpecializedAgent):
    agent_type = "report"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("report")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        payload_data: dict[str, Any] | list[Any] | str = req.data or req.context or req.task
        sections = req.data.get("sections") if isinstance(req.data, dict) else None
        return self.generate(
            req.task,
            payload_data,
            instructions=req.context,
            sections=sections if isinstance(sections, list) else None,
        )

    def generate(
        self,
        title: str,
        data: dict[str, Any] | list[Any] | str,
        instructions: str = "",
        sections: list[str] | None = None,
    ) -> dict[str, Any]:
        default_sections = [
            "Executive Summary",
            "Key Findings",
            "Detailed Analysis",
            "Risks & Challenges",
            "Recommendations",
            "Conclusion",
        ]
        sec_text = "\n".join(f"- {s}" for s in (sections or default_sections))
        data_str = json.dumps(data, indent=2)[:4000] if not isinstance(data, str) else data[:4000]
        user_msg = (
            f"Title: {title}\n"
            f"Instructions: {instructions or 'Generate a structured analytical report.'}\n"
            f"Sections:\n{sec_text}\n\nData:\n{data_str}"
        )

        self._log("tool.markdown_formatter", f"Generating structured report for '{title[:80]}'")
        resp = self.llm_chat(
            [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user_msg}]
        )
        return ReportOutput(
            title=title,
            content=resp.content,
            word_count=len(resp.content.split()),
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def extract_insights(
        self,
        data: dict[str, Any] | str,
        focus: str = "",
        num_insights: int = 5,
    ) -> dict[str, Any]:
        data_str = json.dumps(data, indent=2)[:3000] if not isinstance(data, str) else data
        prompt = (
            f"Extract {num_insights} key insights. {'Focus: ' + focus + '.' if focus else ''}\n"
            'Return JSON: {"insights": ["..."], "summary": "..."}\n\n'
            f"{data_str}"
        )
        parsed, resp = self.llm_json([{"role": "user", "content": prompt}])
        out = parsed if isinstance(parsed, dict) else {"insights": [], "summary": ""}
        out["agent"] = "report-agent"
        out["tokens_used"] = resp.total_tokens
        out["model"] = resp.model
        return out


def create_agent(spec: AgentSpec | None = None) -> ReportAgent:
    return ReportAgent(spec=spec)


def run(title: str, data: dict[str, Any] | str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=title, data=data if isinstance(data, dict) else {}, context=data if isinstance(data, str) else ""))
    return res.data if res.success else {"agent": "report-agent", "title": title, "content": "", "error": res.error}
