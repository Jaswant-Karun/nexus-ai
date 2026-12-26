# AWSE API Reference (`/api/v1/awse`)

- `GET /api/v1/awse/health` — AWSE readiness, trained model count, registered/enabled agent counts.
- `POST /api/v1/awse/analyze` — Returns `understanding` and `requirements`.
- `POST /api/v1/awse/plan` — Synthesizes, validates, evaluates quality, and stores `AwseExecutionRecord` (`x-org-id` isolated).
- `POST /api/v1/awse/validate` — Validates a candidate `AwseWorkflowPlan` DAG without executing.
- `POST /api/v1/awse/execute` — Synthesizes, validates, and submits to Milestone 5 `MultiAgentCoordinator`.
- `GET /api/v1/awse/workflows` — Lists organization-scoped AWSE workflows.
- `GET /api/v1/awse/workflows/{workflow_id}` — Returns full plan and execution record (`x-org-id` enforced).
- `GET /api/v1/awse/workflows/{workflow_id}/explanation` — Returns user-readable `AwseExplanation`.
