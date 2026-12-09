# Research Agent (`research-agent`)

## Responsibility
Synthesizes multi-source technical and market research briefs with explicit inline `[Source N]` citations, evidence separation, depth control (`brief|standard|deep`), and follow-up question generation.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str topic), `documents` (list[str] sources), `context` (str), `data` (`{"depth": "brief|standard|deep"}`).
- **Output (`ResearchOutput`)**: `agent`, `topic`, `depth`, `research`, `follow_ups` (list[str]), `source_count`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `source_synthesizer` (`research:read`, read-only)
- **Permissions**: `agent:execute`, `research:read`

## Policy & Model Requirements
- **Task Type**: `longcontext` (`min_context_tokens: 32768`, `default_model: "auto"`)
- **Policy**: Timeout `60s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("research", {"task": "Solar drip irrigation telemetry trade-offs", "documents": ["LoRaWAN offers 10km rural range."]})
```
