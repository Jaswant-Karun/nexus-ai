# Summarizer Agent (`summarizer-agent`)

## Responsibility
Compresses long-form text using configurable strategies (`stuff`, `map_reduce`, `refine`, `bullet`, `abstractive`) with bounded word limits, focus topics, keyword extraction, and compression metrics.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str text to summarize), `strategy` (str), `context` (str focus fallback), `data` (`{"max_words": int, "focus": str, "bullet_points": bool}`).
- **Output (`SummarizerOutput`)**: `agent`, `strategy`, `summary`, `keywords` (list[str]), `word_count`, `compression`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `chunk_reducer` (`summarize:run`, read-only)
- **Permissions**: `agent:execute`, `summarize:run`

## Policy & Model Requirements
- **Task Type**: `summarization` (`min_context_tokens: 16384`, `default_model: "auto"`)
- **Policy**: Timeout `55s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("summarizer", {"task": "Long architecture whitepaper text...", "strategy": "bullet", "data": {"max_words": 100}})
```
