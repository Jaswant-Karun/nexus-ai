# Report Generator Agent (`report-agent`)

## Responsibility
Compiles executive-ready Markdown reports containing structured headings (Executive Summary, Key Findings, Detailed Analysis, Risks & Challenges, Recommendations, Conclusion) and extracts key insights.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str report title), `data` (dict metrics or `{"sections": list[str]}`), `context` (str instructions).
- **Output (`ReportOutput`)**: `agent`, `title`, `content` (Markdown), `format`, `word_count`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `markdown_formatter` (`reports:generate`, read-only)
- **Permissions**: `agent:execute`, `reports:generate`

## Policy & Model Requirements
- **Task Type**: `creative` (`min_context_tokens: 16384`, `default_model: "auto"`)
- **Policy**: Timeout `60s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("report", {"task": "Platform Readiness Report", "data": {"uptime": "99.95%", "tests_passed": 142}})
```
