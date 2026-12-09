"""AI-powered report and insight generation via unified LLM gateway."""

from __future__ import annotations

import json

from providers.client import complete_json
from schemas.report import (
    InsightRequest,
    InsightResponse,
    ReportRequest,
    ReportResponse,
    ReportSection,
)

_REPORT_SYSTEM = """You are an expert business intelligence analyst for NEXUS AI.
Generate a professional, data-driven report based on the provided data and instructions.
Structure the report with clear sections. Use markdown formatting.
Return JSON: {
  "sections": [{"title": "...", "content": "..."}],
  "executive_summary": "..."
}"""


def generate_report(req: ReportRequest) -> ReportResponse:
    sections_guide = (
        "\n".join(f"- {s}" for s in req.sections)
        if req.sections
        else "- Executive Summary\n- Key Findings\n- Analysis\n- Recommendations"
    )

    user_msg = (
        f"Report Title: {req.title}\n"
        f"Instructions: {req.instructions or 'Generate a comprehensive report.'}\n"
        f"Sections required:\n{sections_guide}\n"
        f"Data:\n{json.dumps(req.data, indent=2)[:4000]}"
    )

    data, resp = complete_json(
        [
            {"role": "system", "content": _REPORT_SYSTEM},
            {"role": "user", "content": user_msg},
        ],
        model=req.model or "auto",
        temperature=0.3,
        task_type="reasoning",
    )
    if not isinstance(data, dict):
        data = {}

    sections: list[ReportSection] = [
        ReportSection(title=s.get("title", "Section"), content=s.get("content", ""))
        for s in data.get("sections", [])
    ]
    executive = data.get("executive_summary", "")
    if executive and not any(s.title.lower().startswith("executive") for s in sections):
        sections.insert(0, ReportSection(title="Executive Summary", content=executive))

    full_content = "\n\n".join(f"## {s.title}\n{s.content}" for s in sections)

    return ReportResponse(
        title=req.title,
        content=full_content,
        sections=sections,
        format=req.format.value,
        word_count=len(full_content.split()),
        model=resp.model,
        tokens_used=resp.total_tokens,
    )


def generate_insights(req: InsightRequest) -> InsightResponse:
    user_msg = (
        f"Analyse this data and extract {req.num_insights} key insights.\n"
        f"Focus: {req.focus or 'overall patterns and anomalies'}\n"
        f"Data:\n{json.dumps(req.data, indent=2)[:3000]}\n\n"
        'Return JSON: {"insights": ["..."], "data_summary": "..."}'
    )
    raw, resp = complete_json(
        [{"role": "user", "content": user_msg}],
        model=req.model or "auto",
        temperature=0.3,
        task_type="reasoning",
    )
    if not isinstance(raw, dict):
        raw = {}
    return InsightResponse(
        insights=raw.get("insights", []),
        data_summary=raw.get("data_summary", ""),
        model=resp.model,
        tokens_used=resp.total_tokens,
    )
