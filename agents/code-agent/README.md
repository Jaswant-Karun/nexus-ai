# Code Agent (`code-agent`)

## Responsibility
Generates, reviews, debugs, refactors, and scaffolds unit tests for typed production software across Python, TypeScript, Go, SQL, Dart, and Bash.

## Input / Output Contract
- **Input (`AgentInput`)**: `task`, `data` (`{"language": "python", "action": "generate|review|debug|refactor|tests"}`), `context`.
- **Output (`CodeOutput`)**: `agent`, `language`, `code`, `full_response`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `code_extractor`, `test_scaffolder`
- **Permissions**: `agent:execute`, `code:generate`, `code:review`

## Policy & Model Requirements
- **Task Type**: `coding` (`min_context_tokens: 32768`)
- **Policy**: Timeout `60s`, Max retries `2`.
