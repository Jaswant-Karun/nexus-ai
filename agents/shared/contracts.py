"""NEXUS AI — Typed Pydantic v2 contracts for all 13 specialized agents."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field


class AgentToolSpec(BaseModel):
    name: str
    description: str
    required_permission: str = "agent:execute"
    read_only: bool = True


class AgentModelRequirements(BaseModel):
    default_model: str = "auto"
    preferred_task_type: str = "general"
    min_context_tokens: int = 8192
    requires_json: bool = False
    fallback_models: list[str] = Field(
        default_factory=lambda: ["gemini-2.5-flash", "claude-3-5-sonnet", "gpt-4o-mini", "llama3.2"]
    )


class AgentPolicy(BaseModel):
    timeout_seconds: float = Field(default=45.0, ge=1.0, le=300.0)
    max_retries: int = Field(default=2, ge=0, le=5)
    backoff_seconds: float = Field(default=0.25, ge=0.0, le=5.0)
    isolate_failures: bool = True


class AgentSpec(BaseModel):
    type: str
    folder: str
    name: str
    version: str = "2.0.0"
    category: str
    responsibility: str
    description: str
    icon: str
    enabled: bool = True
    temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    permissions: list[str] = Field(default_factory=lambda: ["agent:execute"])
    tools: list[AgentToolSpec] = Field(default_factory=list)
    model_requirements: AgentModelRequirements = Field(default_factory=AgentModelRequirements)
    policy: AgentPolicy = Field(default_factory=AgentPolicy)
    use_in: list[str] = Field(default_factory=lambda: ["/chat"])
    example_task: str = ""
    input_schema_summary: dict[str, str] = Field(default_factory=dict)
    output_schema_summary: dict[str, str] = Field(default_factory=dict)


class AgentInput(BaseModel):
    task: str = Field(min_length=1, max_length=25_000)
    context: str = Field(default="", max_length=25_000)
    documents: list[str] = Field(default_factory=list)
    data: dict[str, Any] = Field(default_factory=dict)
    model: str = "auto"
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    strategy: str = "standard"
    top_k: int = Field(default=5, ge=1, le=50)
    max_steps: int = Field(default=8, ge=1, le=25)
    timeout_seconds: float | None = Field(default=None, ge=0.1, le=300.0)
    max_retries: int | None = Field(default=None, ge=0, le=5)
    caller_permissions: list[str] = Field(default_factory=list)
    raise_on_error: bool = False


class AgentLogEntry(BaseModel):
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    event: str
    message: str
    agent_type: str
    metadata: dict[str, Any] = Field(default_factory=dict)


class AgentExecutionResult(BaseModel):
    execution_id: str
    agent: str
    agent_type: str
    version: str
    task: str
    status: Literal["completed", "failed", "disabled", "timeout", "forbidden"]
    success: bool
    answer: str = ""
    data: dict[str, Any] = Field(default_factory=dict)
    model_used: str = ""
    provider_used: str = ""
    tokens_used: int = 0
    cost_usd: float = 0.0
    duration_ms: float = 0.0
    retries: int = 0
    fallback_used: bool = False
    error: str | None = None
    logs: list[AgentLogEntry] = Field(default_factory=list)
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class AgentConfigPatch(BaseModel):
    enabled: bool | None = None
    default_model: str | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    timeout_seconds: float | None = Field(default=None, ge=1.0, le=300.0)
    max_retries: int | None = Field(default=None, ge=0, le=5)
    permissions: list[str] | None = None
