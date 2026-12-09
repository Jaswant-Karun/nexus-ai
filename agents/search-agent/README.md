# Smart Search Agent (`search-agent`)

## Responsibility
Performs fast normalized BM25 ranking over supplied document collections and synthesizes concise, strictly grounded answers citing `[Result N]`.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str query), `documents` (list[str]), `context` (str fallback), `top_k` (int).
- **Output (`SearchOutput`)**: `agent`, `query`, `answer`, `hits` (`[{id, score, text}]`), `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `bm25_retriever` (`search:read`, read-only)
- **Permissions**: `agent:execute`, `search:read`

## Policy & Model Requirements
- **Task Type**: `general` (`default_model: "auto"`)
- **Policy**: Timeout `35s`, Max retries `2` with isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("search", {"task": "rate limiting policy", "documents": ["Gateway enforces 60 req/min rate limiting.", "Auth uses JWT."]})
```
