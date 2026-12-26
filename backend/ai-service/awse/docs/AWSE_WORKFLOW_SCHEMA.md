# AWSE Workflow Schema

Defined in `backend/ai-service/awse/schemas.py` (`AwseWorkflowPlan`, `AwseNode`, `AwseEdge`, `ValidationReport`).
Every node declares `node_id`, `agent_id`, `task_description`, `input_mapping`, `output_schema`, `dependencies`, `execution_policy`, `timeout`, `retry_policy`, and `required_permissions`.
