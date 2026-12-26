"""Typed Pydantic v2 schemas for NEXUS Independent AWSE."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field

WorkflowStrategy = Literal["sequential", "parallel", "conditional", "hybrid"]
ExecutionMode = Literal["plan_only", "validate_only", "execute", "human_approval"]


class TaskUnderstanding(BaseModel):
    task_id: str = Field(default_factory=lambda: f"task_{uuid.uuid4().hex[:10]}")
    original_request: str
    normalized_request: str
    objective: str
    intent: str
    intent_confidence: float = 0.0
    intent_fallback_used: bool = False
    intent_fallback_reason: str | None = None
    domain: list[str] = Field(default_factory=list)
    domain_confidence: float = 0.0
    domain_fallback_used: bool = False
    domain_fallback_reason: str | None = None
    complexity: Literal["simple", "moderate", "complex", "expert"] = "moderate"
    complexity_confidence: float = 0.0
    expected_output: str = "structured_response"
    knowledge_retrieval_needed: bool = False
    multi_agent_needed: bool = True
    approval_required: bool = False
    local_llm_used: bool = False


class ExtractedRequirements(BaseModel):
    task_id: str
    objective: str
    intent: str
    domain: list[str]
    complexity: Literal["simple", "moderate", "complex", "expert"]
    expected_output: str
    required_capabilities: list[str] = Field(default_factory=list)
    required_agents: list[str] = Field(default_factory=list)
    required_tools: list[str] = Field(default_factory=list)
    knowledge_requirements: list[str] = Field(default_factory=list)
    constraints: list[str] = Field(default_factory=list)
    dependencies: list[str] = Field(default_factory=list)
    risk_level: Literal["low", "medium", "high"] = "low"
    approval_required: bool = False
    confidence: float = 0.0
    assumptions: list[str] = Field(default_factory=list)


class CapabilityMatch(BaseModel):
    agent_id: str
    name: str
    role_tier: Literal["primary", "supporting", "review", "validation", "fallback"]
    selected: bool
    matched_capabilities: list[str] = Field(default_factory=list)
    reason: str


class AwseNode(BaseModel):
    node_id: str
    agent_id: str
    task_description: str
    input_mapping: dict[str, str] = Field(default_factory=dict)
    output_schema: dict[str, str] = Field(default_factory=dict)
    dependencies: list[str] = Field(default_factory=list)
    execution_policy: Literal["required", "optional", "conditional"] = "required"
    condition: str | None = None
    timeout: float = Field(default=30.0, ge=1.0, le=300.0)
    retry_policy: dict[str, int] = Field(default_factory=lambda: {"max_retries": 1})
    required_permissions: list[str] = Field(default_factory=lambda: ["agent:execute"])


class AwseEdge(BaseModel):
    source: str
    target: str
    condition: str | None = None


class ValidationReport(BaseModel):
    valid: bool
    errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    checked_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class AwseWorkflowPlan(BaseModel):
    workflow_id: str = Field(default_factory=lambda: f"awse_{uuid.uuid4().hex[:12]}")
    workflow_version: str = "1.0.0"
    task_id: str
    objective: str
    strategy: WorkflowStrategy
    nodes: list[AwseNode] = Field(default_factory=list)
    edges: list[AwseEdge] = Field(default_factory=list)
    execution_order: list[str] = Field(default_factory=list)
    conditions: dict[str, str] = Field(default_factory=dict)
    selected_agents: list[str] = Field(default_factory=list)
    selected_tools: list[str] = Field(default_factory=list)
    estimated_resources: dict[str, Any] = Field(default_factory=dict)
    approval_requirements: dict[str, Any] = Field(default_factory=dict)
    confidence: float = 0.0
    assumptions: list[str] = Field(default_factory=list)
    validation_status: ValidationReport = Field(default_factory=lambda: ValidationReport(valid=False))
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class WorkflowQualityEvaluation(BaseModel):
    capability_coverage: float
    dependency_correctness: float
    agent_relevance: float
    resource_feasibility: float
    execution_safety: float
    output_completeness: float
    redundant_agents: list[str] = Field(default_factory=list)
    missing_validation_steps: list[str] = Field(default_factory=list)
    overall_score: float


class AwseExplanation(BaseModel):
    workflow_id: str
    task_interpretation: str
    intent: str
    domain: list[str]
    complexity: str
    selected_agents: list[CapabilityMatch]
    strategy: str
    dependencies: list[str]
    constraints: list[str]
    assumptions: list[str]
    confidence: float
    validation_result: ValidationReport
    fallback_reasons: list[str] = Field(default_factory=list)
    execution_status: str = "planned"


class AwseExecutionRecord(BaseModel):
    workflow_id: str
    organization_id: str
    user_id: str
    mode: ExecutionMode
    status: Literal["planned", "validated", "awaiting_approval", "completed", "failed", "rejected"]
    understanding: TaskUnderstanding
    requirements: ExtractedRequirements
    plan: AwseWorkflowPlan
    quality: WorkflowQualityEvaluation
    explanation: AwseExplanation
    execution_result: dict[str, Any] | None = None
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
