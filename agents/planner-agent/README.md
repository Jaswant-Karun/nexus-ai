# Planner Agent (`planner-agent`)

## Responsibility
Decomposes complex multi-step user goals into dependency-ordered subtask DAGs assigned to specialized NEXUS AI agents, and supports structured failure replanning.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str goal), `context` (str), `data` (`{"constraints": list[str]}` optional), `max_steps` (int, 1-25).
- **Output (`PlannerOutput`)**: `agent`, `plan_id`, `goal`, `strategy`, `reasoning`, `subtasks` (ordered step dicts with `agent_role`, `depends_on`, `priority`), `execution_order`, `replanned`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `dag_decomposer` (`workflow:plan`, read-only)
- **Permissions**: `agent:execute`, `workflow:plan`

## Policy & Model Requirements
- **Task Type**: `planning` (`requires_json: true`, `default_model: "auto"`)
- **Policy**: Timeout `50s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("planner", {"task": "Build an offline-ready smart irrigation advisory platform", "max_steps": 6})
```
