# Validator Agent (`validator-agent`)

## Responsibility
Verifies factual consistency, hallucination risk, safety compliance, and deterministic JSON Schema conformance before agent or workflow outputs are finalized.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (str content to validate), `context` (str task context), `data` (`{"schema": dict}` optional JSON schema).
- **Output (`ValidatorOutput`)**: `agent`, `valid`, `confidence`, `issues`, `safe`, `hallucinations_detected`, `score`, `verdict` (`pass|warn|fail`), `passed`, `feedback`, `answer`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `schema_validator` (`validate:run`, read-only), `safety_verifier` (`validate:run`, read-only)
- **Permissions**: `agent:execute`, `validate:run`

## Policy & Model Requirements
- **Task Type**: `reasoning` (`requires_json: true`, `default_model: "auto"`)
- **Policy**: Timeout `40s`, Max retries `2` with exponential backoff and isolated failure reporting.

## Example
```python
from agents.shared.registry import execute_registered_agent
res = execute_registered_agent("validator", {"task": "{\"status\": \"ok\"}", "data": {"schema": {"required": ["status"]}}})
```
