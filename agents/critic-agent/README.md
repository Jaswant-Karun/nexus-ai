# Critic Agent (`critic-agent`)

## Responsibility
Evaluates solutions across 5 weighted quality dimensions (accuracy, completeness, clarity, safety, actionability), assigns a pass/fail verdict, and returns revised text when quality falls below threshold.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (content to review), `context` (task goal), `data.domain`.
- **Output (`CriticOutput`)**: `overall_score`, `scores`, `strengths`, `weaknesses`, `suggestions`, `verdict`, `revised_output`, `passed`, `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `rubric_scorer`
- **Permissions**: `agent:execute`, `quality:review`

## Policy & Model Requirements
- **Task Type**: `reasoning` (`requires_json: true`)
- **Policy**: Timeout `45s`, Max retries `2`.
