# Reasoning Agent (`reasoning-agent`)

## Responsibility
Applies structured multi-strategy reasoning (`chain_of_thought`, `react`, `tree_of_thought`, `socratic`, `self_consistency`) to complex engineering, architectural, and strategic trade-offs.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str question), `strategy` (str: `chain_of_thought|react|tree_of_thought|socratic|self_consistency`), `context` (str), `documents` (list[str]).
- **Output (`ReasoningOutput`)**: `agent`, `strategy`, `question`, `answer`, `steps`, `alternatives`, `conclusion`, `confidence`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `strategy_selector` (`reasoning:run`, read-only)
- **Permissions**: `agent:execute`, `reasoning:run`

## Policy & Model Requirements
- **Task Type**: `reasoning` (`min_context_tokens: 16384`, `default_model: "auto"`)
- **Policy**: Timeout `60s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("reasoning", {"task": "Compare modular monolith vs microservices for an early-stage AI SaaS", "strategy": "tree_of_thought"})
```
