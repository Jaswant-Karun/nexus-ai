# Recommendation Agent (`recommendation-agent`)

## Responsibility
Ranks candidate items, architectures, tools, or documents against a query using unified gateway dense embeddings (with deterministic TF-cosine fallback) and rationale synthesis.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str query), `documents` (list[str] candidates), `data` (dict fallback candidates), `top_k` (int).
- **Output (`RecommendationOutput`)**: `agent`, `query`, `total_candidates`, `recommendations` (`[{rank, id, text, score, metadata}]`), `answer`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `similarity_ranker` (`embeddings:read`, read-only)
- **Permissions**: `agent:execute`, `embeddings:read`

## Policy & Model Requirements
- **Task Type**: `general` (`default_model: "auto"`)
- **Policy**: Timeout `35s`, Max retries `2` with isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("recommendation", {"task": "Best vector database for metadata filtering", "documents": ["Qdrant", "Redis", "PostgreSQL pgvector"], "top_k": 2})
```
