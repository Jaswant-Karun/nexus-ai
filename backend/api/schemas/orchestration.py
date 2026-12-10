from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class OrchestrationRequest(BaseModel):
    problem: str = Field(min_length=10, max_length=4000)
    context: str | None = Field(default=None, max_length=4000)
    clarifications: dict[str, str] = Field(default_factory=dict)
    documents: list[str] = Field(default_factory=list, max_length=20)
    model: str = Field(default="auto", max_length=100)
    execution_mode: Literal["auto", "sequential", "parallel"] = "auto"
    max_retries: int = Field(default=1, ge=0, le=3)
    max_qc_revisions: int = Field(default=1, ge=0, le=2)
    node_timeout_seconds: float = Field(default=35.0, ge=0.5, le=180.0)
    request_id: str | None = Field(default=None, max_length=128)


class ProblemUnderstanding(BaseModel):
    objective: str
    constraints: list[str] = Field(default_factory=list)
    expected_outcomes: list[str] = Field(default_factory=list)
    domain: str
    complexity: Literal["low", "medium", "high"]
    missing_information: list[str] = Field(default_factory=list)
    clarification_needed: bool = False
    clarification_questions: list[str] = Field(default_factory=list)


class SelectedAgentPlan(BaseModel):
    agent_type: str
    name: str
    reason: str
    tools: list[str] = Field(default_factory=list)
    model: str = "auto"
    permissions: list[str] = Field(default_factory=list)
    parallel_group: int = 0


class AgentStep(BaseModel):
    name: str
    agent_type: str = ""
    role: str
    reason: str = ""
    status: str
    output: str
    tools: list[str] = Field(default_factory=list)
    model_used: str = ""
    provider_used: str = ""
    duration_ms: float = 0.0
    tokens_used: int = 0
    attempts: int = 0
    error: str | None = None


class WorkflowNode(BaseModel):
    id: str
    name: str
    kind: str
    agent_type: str = ""
    task: str = ""
    status: str
    depends_on: list[str] = Field(default_factory=list)
    tools: list[str] = Field(default_factory=list)
    model: str = "auto"
    execution_mode: Literal["sequential", "parallel"] = "sequential"
    stage: int = 0
    attempts: int = 0
    duration_ms: float = 0.0
    tokens_used: int = 0
    output: str = ""
    error: str | None = None


class EvidenceItem(BaseModel):
    title: str
    source: str
    relevance: str


class ConfidenceAssessment(BaseModel):
    score: int = Field(ge=0, le=100)
    level: Literal["low", "medium", "high"]
    basis: list[str] = Field(default_factory=list)


class ExplainabilityMetadata(BaseModel):
    workflow_summary: str
    agent_selection_reasons: dict[str, str] = Field(default_factory=dict)
    dag_edges: list[dict[str, str]] = Field(default_factory=list)
    parallel_stages: list[list[str]] = Field(default_factory=list)
    retrieval_decisions: dict[str, bool] = Field(default_factory=dict)
    decision_factors: list[str] = Field(default_factory=list)
    validation_summary: str = ""
    confidence_basis: ConfidenceAssessment


class CostAssessment(BaseModel):
    estimate: str
    data_source: str
    assumptions: list[str] = Field(default_factory=list)
    uncertainty: str


class CriticSummary(BaseModel):
    verdict: str = "needs_revision"
    overall_score: float = 0.0
    evaluation_method: str = ""
    scores: dict[str, int] = Field(default_factory=dict)
    unsupported_claims: list[str] = Field(default_factory=list)
    contradictions: list[str] = Field(default_factory=list)
    missing_requirements: list[str] = Field(default_factory=list)
    weak_evidence: list[str] = Field(default_factory=list)
    flagged_assumptions: list[str] = Field(default_factory=list)
    incomplete_outputs: list[str] = Field(default_factory=list)
    suggestions: list[str] = Field(default_factory=list)
    passed: bool = False


class ValidationSummary(BaseModel):
    valid: bool = True
    verdict: str = "pending"
    score: int = 0
    passed: bool = False
    evaluation_method: str = ""
    checks: list[dict[str, Any]] = Field(default_factory=list)
    issues: list[dict[str, Any]] = Field(default_factory=list)
    schema_errors: list[str] = Field(default_factory=list)
    missing_sections: list[str] = Field(default_factory=list)
    citation_issues: list[str] = Field(default_factory=list)
    numerical_issues: list[str] = Field(default_factory=list)
    missing_or_failed_agents: list[str] = Field(default_factory=list)
    feedback: str = ""


class RecommendationSummary(BaseModel):
    recommended_option: str = ""
    rationale: str = ""
    evaluation_method: str = ""
    evaluation_criteria: list[dict[str, Any]] = Field(default_factory=list)
    alternatives: list[dict[str, Any]] = Field(default_factory=list)
    trade_offs: list[str] = Field(default_factory=list)
    uncertainty: dict[str, Any] = Field(default_factory=dict)


class QualityControlReport(BaseModel):
    critic: CriticSummary | None = None
    validation: ValidationSummary | None = None
    recommendation: RecommendationSummary | None = None
    warnings: list[str] = Field(default_factory=list)
    revision_attempts: int = 0
    max_revision_attempts: int = 1
    revision_history: list[dict[str, Any]] = Field(default_factory=list)
    loop_prevented: bool = False


class SolutionReport(BaseModel):
    request_id: str
    execution_id: str = ""
    title: str
    summary: str
    recommendation: str
    implementation_steps: list[str] = Field(default_factory=list)
    cost_estimate: str
    cost_assessment: CostAssessment
    risks: list[str] = Field(default_factory=list)
    alternatives: list[dict[str, Any]] = Field(default_factory=list)
    trade_offs: list[str] = Field(default_factory=list)
    uncertainty: dict[str, Any] = Field(default_factory=dict)
    confidence_score: int = Field(default=0, ge=0, le=100)
    confidence_basis: list[str] = Field(default_factory=list)
    validation_status: str = "pending"
    evidence: list[EvidenceItem] = Field(default_factory=list)
    generated_at: str = ""


class WorkflowExecutionState(BaseModel):
    workflow_id: str
    execution_id: str
    status: str
    current_node: str | None = None
    completed_nodes: list[str] = Field(default_factory=list)
    failed_nodes: list[str] = Field(default_factory=list)
    cancelled_nodes: list[str] = Field(default_factory=list)
    start_time: str
    end_time: str | None = None
    agent_outputs: dict[str, str] = Field(default_factory=dict)
    errors: list[str] = Field(default_factory=list)
    metrics: dict[str, float] = Field(default_factory=dict)
    final_output: str | None = None
    cancelled: bool = False


class OrchestrationResponse(BaseModel):
    request_id: str
    problem: str
    intent: str
    domain: str
    plan: list[str]
    agents: list[AgentStep]
    next_actions: list[str]
    complexity: str
    selected_tools: list[str]
    rag_required: bool
    memory_required: bool
    external_search_required: bool
    validation_required: bool
    workflow: list[WorkflowNode]
    evidence: list[EvidenceItem]
    decision_factors: list[str]
    assumptions: list[str]
    confidence: int = Field(ge=0, le=100)
    validation_status: str
    execution: WorkflowExecutionState
    understanding: ProblemUnderstanding | None = None
    selected_agents: list[SelectedAgentPlan] = Field(default_factory=list)
    explainability: ExplainabilityMetadata | None = None
    quality_control: QualityControlReport | None = None
    report: SolutionReport | None = None
    user_id: str | None = None
    org_id: str | None = None


class AwseExecutionSummary(BaseModel):
    execution_id: str
    workflow_id: str
    request_id: str
    problem: str
    domain: str
    complexity: str
    status: str
    validation_status: str
    confidence: int
    total_nodes: int
    completed_nodes: int
    failed_nodes: int
    start_time: str
    end_time: str | None = None
    has_report: bool = False
    selected_agents: list[str] = Field(default_factory=list)
