# Memory Agent (`memory-agent`)

## Responsibility
Stores, scores, summarizes, and recalls short-term working memory and persistent SQLite-backed long-term memories across sessions and conversations.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str query or operation), `context` (optional string to persist immediately), `data` (`{"action": "recall|summarize", "importance": float, "memory_type": str}`), `top_k` (int).
- **Output (`MemoryOutput`)**: `agent`, `answer`, `memories` (list of matched/stored memory entries), `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `memory_store` (`memory:write`, read/write), `memory_summarizer` (`memory:read`, read-only)
- **Permissions**: `agent:execute`, `memory:read`, `memory:write`

## Policy & Model Requirements
- **Task Type**: `summarization` (`default_model: "auto"`, `min_context_tokens: 8192`)
- **Policy**: Timeout `30s`, Max retries `1` with isolated failure reporting. Uses `MEMORY_AGENT_DB_PATH` (defaults to `agents/.nexus_agent_memory.db`).

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("memory", {"task": "Recall deployment infrastructure", "context": "We deploy AI services on Kubernetes."})
```
