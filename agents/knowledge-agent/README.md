# Knowledge Agent (`knowledge-agent`)

## Responsibility
Answers user queries strictly grounded in provided context documents using inline `[Doc N]` source citations and knowledge-base summaries.

## Input / Output Contract
- **Input (`AgentInput`)**: `task` (question), `documents` (`list[str]`), `context`.
- **Output (`KnowledgeOutput`)**: `agent`, `question`, `answer`, `sources` (`[{"doc_number", "title"}]`), `tokens_used`, `model`.

## Tools & Permissions
- **Tools**: `citation_extractor`
- **Permissions**: `agent:execute`, `knowledge:read`

## Policy & Model Requirements
- **Task Type**: `longcontext` (`min_context_tokens: 32768`)
- **Policy**: Timeout `45s`, Max retries `2`.
