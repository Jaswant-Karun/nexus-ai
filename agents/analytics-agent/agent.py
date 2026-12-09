"""NEXUS AI — Analytics Agent (Data & KPI insights, anomaly detection, SQL synthesis)."""

from __future__ import annotations

import json
import os
import statistics
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM_PROMPT = """You are the NEXUS AI Analytics Agent — an expert data analyst.
Your capabilities:
- Statistical analysis (descriptive, inferential, predictive)
- Trend detection and anomaly identification
- KPI analysis and business intelligence
- Chart and visualization recommendations
- Optimized SQL query generation

Always:
1. Analyze provided metrics quantitatively and show key calculations
2. Flag significant anomalies or risks clearly
3. Provide 3-5 concrete, prioritized actionable recommendations
4. State confidence level (low/medium/high) based on available evidence"""


class AnalyticsOutput(BaseModel):
    agent: str = "analytics-agent"
    task: str
    answer: str
    anomalies: dict[str, Any] | None = None
    tokens_used: int = 0
    model: str = "auto"


class AnalyticsAgent(BaseSpecializedAgent):
    agent_type = "analytics"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("analytics")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        return self.analyze(req.task, data=req.data or None, context=req.context)

    def analyze(
        self,
        task: str,
        data: dict[str, Any] | None = None,
        context: str = "",
    ) -> dict[str, Any]:
        messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
        if context:
            messages.append({"role": "system", "content": f"Context:\n{context}"})

        anomaly_report: dict[str, Any] | None = None
        if data and isinstance(data.get("series"), list) and all(isinstance(x, (int, float)) for x in data["series"]):
            anomaly_report = self.detect_anomalies([float(x) for x in data["series"]], label=str(data.get("label", "series")))
            self._log("tool.anomaly_detector", "Computed numeric series statistics", metadata=anomaly_report)

        user_content = task
        if data:
            user_content += f"\n\nData:\n{json.dumps(data, indent=2)[:4000]}"
        if anomaly_report:
            user_content += f"\n\nComputed Anomaly Statistics:\n{json.dumps(anomaly_report, indent=2)}"

        messages.extend(self.history[-8:])
        messages.append({"role": "user", "content": user_content})

        resp = self.llm_chat(messages)
        self.history.extend([
            {"role": "user", "content": user_content},
            {"role": "assistant", "content": resp.content},
        ])
        out = AnalyticsOutput(
            task=task,
            answer=resp.content,
            anomalies=anomaly_report,
            tokens_used=resp.total_tokens,
            model=resp.model,
        )
        return out.model_dump()

    def generate_sql(self, description: str, schema: str) -> str:
        self._log("tool.sql_generator", "Generating SQL query", metadata={"description": description[:120]})
        resp = self.llm_chat(
            [
                {"role": "system", "content": "You are a PostgreSQL expert. Return clean, read-only SQL only."},
                {"role": "user", "content": f"Generate optimized SQL for: {description}\n\nSchema:\n{schema}"},
            ],
            temperature=0.1,
        )
        return resp.content

    def detect_anomalies(self, data: list[float], label: str = "metric") -> dict[str, Any]:
        if len(data) < 3:
            return {"label": label, "anomalies": [], "count": 0, "note": "Need at least 3 data points"}
        mean = statistics.mean(data)
        stdev = statistics.stdev(data)
        thresh = 2.0
        anomalies = (
            [
                {"index": i, "value": v, "zscore": round((v - mean) / stdev, 3)}
                for i, v in enumerate(data)
                if abs(v - mean) > thresh * stdev
            ]
            if stdev > 0
            else []
        )
        return {
            "label": label,
            "mean": round(mean, 4),
            "stdev": round(stdev, 4),
            "threshold": f"{thresh}sigma",
            "anomalies": anomalies,
            "count": len(anomalies),
        }


def create_agent(spec: AgentSpec | None = None) -> AnalyticsAgent:
    return AnalyticsAgent(spec=spec)


def run(task: str, data: dict[str, Any] | None = None, context: str = "") -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=task, data=data or {}, context=context))
    return res.data if res.success else {"agent": "analytics-agent", "task": task, "answer": "", "error": res.error, "tokens_used": res.tokens_used}
