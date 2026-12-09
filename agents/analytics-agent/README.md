# Analytics Agent (`analytics-agent`)

## Responsibility
Performs quantitative KPI analysis, Z-score anomaly detection on numeric metric series, SQL query synthesis, and prioritized recommendation generation.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str), `data` (`{"series": list[float], "label": str}` optional), `context` (str), `model` (`"auto"` default).
- **Output (`AnalyticsOutput`)**: `agent`, `task`, `answer`, `anomalies` (optional Z-score report), `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `anomaly_detector` (read-only), `sql_generator` (read-only)
- **Permissions**: `agent:execute`, `analytics:read`, `sql:generate`

## Policy & Model Requirements
- **Task Type**: `reasoning` (`min_context_tokens: 16384`, fallback chain Gemini -> Claude -> OpenAI -> Ollama)
- **Policy**: Timeout `45s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("analytics", {"task": "Analyze Q3 churn and revenue", "data": {"series": [10, 11, 10, 50]}})
```
