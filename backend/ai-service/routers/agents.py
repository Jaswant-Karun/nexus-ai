"""
Router — Agent Registry, Execution & Telemetry endpoints.
Wires FastAPI cleanly to the canonical 13 specialized NEXUS AI agents in /agents/.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

router = APIRouter(prefix="/agents", tags=["Agents"])

_PROJECT_ROOT = Path(__file__).resolve().parents[3]
_AGENTS_DIR = _PROJECT_ROOT / "agents"
if str(_AGENTS_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENTS_DIR))

from shared.contracts import AgentConfigPatch, AgentInput  # noqa: E402
from shared.llm_client import provider_info  # noqa: E402
from shared.registry import (  # noqa: E402
    execute_registered_agent,
    get_registered_agent,
    get_recent_executions,
    list_registered_agents,
    update_agent_config,
)
from shared.store import get_agent_metrics  # noqa: E402


class AgentRunRequest(BaseModel):
    agent_type: str = Field(default="analytics", min_length=1, max_length=64)
    task: str = Field(min_length=1, max_length=25_000)
    context: str = Field(default="", max_length=25_000)
    documents: list[str] = Field(default_factory=list)
    data: dict[str, Any] = Field(default_factory=dict)
    model: str = "auto"
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    strategy: str = "chain_of_thought"
    top_k: int = Field(default=5, ge=1, le=50)
    max_steps: int = Field(default=8, ge=1, le=25)
    timeout_seconds: float | None = Field(default=None, ge=0.5, le=300.0)
    max_retries: int | None = Field(default=None, ge=0, le=5)


class AgentRunResponse(BaseModel):
    execution_id: str
    agent: str
    agent_type: str
    version: str = "2.0.0"
    task: str
    status: str
    answer: str
    extra: dict[str, Any] = Field(default_factory=dict)
    data: dict[str, Any] = Field(default_factory=dict)
    tokens_used: int = 0
    cost_usd: float = 0.0
    duration_ms: float = 0.0
    retries: int = 0
    fallback_used: bool = False
    model_used: str = ""
    provider_used: str = ""
    success: bool
    error: str | None = None
    logs: list[dict[str, Any]] = Field(default_factory=list)
    timestamp: str


def _safe_provider_info() -> dict[str, Any]:
    try:
        return provider_info()
    except Exception:
        return {"active_provider": "none", "active_model": "unconfigured"}


def _parse_permissions(raw: str | None, role: str | None) -> list[str]:
    if raw and raw.strip():
        return [p.strip() for p in raw.split(",") if p.strip()]
    normalized = (role or "").strip().upper()
    if normalized in ("VIEWER", "GUEST"):
        return ["agent:read"]
    return []


@router.post("/run", response_model=AgentRunResponse, summary="Execute any registered NEXUS AI agent")
def run_agent(
    req: AgentRunRequest,
    x_user_id: str | None = Header(default=None, alias="x-user-id"),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
    x_user_role: str | None = Header(default=None, alias="x-user-role"),
    x_user_permissions: str | None = Header(default=None, alias="x-user-permissions"),
) -> AgentRunResponse:
    agent_type = req.agent_type.strip().lower()
    if not get_registered_agent(agent_type):
        all_types = [a["type"] for a in list_registered_agents(include_metrics=False)]
        raise HTTPException(
            status_code=400,
            detail=f"Unknown agent type '{req.agent_type}'. Valid: {sorted(all_types)}",
        )

    caller_perms = _parse_permissions(x_user_permissions, x_user_role)
    agent_input = AgentInput(
        task=req.task,
        context=req.context,
        documents=req.documents,
        data=req.data,
        model=req.model or "auto",
        temperature=req.temperature,
        strategy=req.strategy,
        top_k=req.top_k,
        max_steps=req.max_steps,
        timeout_seconds=req.timeout_seconds,
        max_retries=req.max_retries,
        caller_permissions=caller_perms,
        raise_on_error=False,
    )

    res = execute_registered_agent(
        agent_type,
        agent_input,
        user_id=x_user_id,
        org_id=x_org_id,
        persist=True,
    )

    if res.status == "forbidden":
        raise HTTPException(status_code=403, detail=res.error or "Permission denied")
    if res.status == "disabled":
        raise HTTPException(status_code=409, detail=res.error or "Agent is currently disabled")
    if res.status == "timeout":
        raise HTTPException(status_code=504, detail=res.error or "Agent execution timed out")
    if not res.success:
        err = res.error or "Agent execution failed"
        lowered = err.lower()
        if any(
            tok in lowered
            for tok in (
                "api key",
                "no ai provider",
                "not configured",
                "missing_credentials",
                "unavailable",
                "connection",
                "ollama",
                "rate limit",
            )
        ):
            raise HTTPException(status_code=503, detail=f"AI provider unavailable: {err}")
        raise HTTPException(status_code=500, detail=err)

    extra = {
        k: v
        for k, v in res.data.items()
        if k not in ("answer", "summary", "research", "review", "code", "comparison", "feedback", "content")
    }
    return AgentRunResponse(
        execution_id=res.execution_id,
        agent=res.agent,
        agent_type=res.agent_type,
        version=res.version,
        task=res.task,
        status=res.status,
        answer=res.answer,
        extra=extra,
        data=res.data,
        tokens_used=res.tokens_used,
        cost_usd=res.cost_usd,
        duration_ms=res.duration_ms,
        retries=res.retries,
        fallback_used=res.fallback_used,
        model_used=res.model_used,
        provider_used=res.provider_used,
        success=res.success,
        error=res.error,
        logs=[entry.model_dump() for entry in res.logs],
        timestamp=res.timestamp,
    )


@router.get("/registry", summary="Canonical metadata, capabilities, policies, and metrics for all agents")
def get_registry() -> dict[str, Any]:
    pinfo = _safe_provider_info()
    agents = list_registered_agents(include_metrics=True)
    summary = get_agent_metrics()
    return {
        "active_provider": pinfo.get("active_provider", "none"),
        "active_model": pinfo.get("active_model", "unconfigured"),
        "total": len(agents),
        "agents": agents,
        "summary_metrics": summary,
    }


@router.get("/list", summary="List all registered agents with metadata and live metrics")
def list_agents() -> dict[str, Any]:
    return get_registry()


@router.get("/roles", summary="Legacy alias for /list")
def list_roles() -> dict[str, Any]:
    return get_registry()


@router.get("/executions", summary="List persisted agent execution history")
def list_agent_executions(
    agent_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
) -> dict[str, Any]:
    executions = get_recent_executions(
        agent_type=agent_type.strip().lower() if agent_type else None,
        status=status.strip().lower() if status else None,
        limit=limit,
        org_id=x_org_id if os.getenv("ENFORCE_EXECUTION_ORG_FILTER") == "1" else None,
    )
    metrics = get_agent_metrics(agent_type.strip().lower() if agent_type else None)
    return {
        "total": len(executions),
        "executions": executions,
        "metrics": metrics,
    }


@router.get("/metrics", summary="Aggregated execution metrics across registered agents")
def agent_metrics(agent_type: str | None = Query(default=None)) -> dict[str, Any]:
    return get_agent_metrics(agent_type.strip().lower() if agent_type else None)


@router.get("/logs", summary="Structured execution log stream across registered agents")
def agent_logs(
    agent_type: str | None = Query(default=None),
    level: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=300),
) -> dict[str, Any]:
    executions = get_recent_executions(
        agent_type=agent_type.strip().lower() if agent_type else None,
        limit=50,
    )
    flattened: list[dict[str, Any]] = []
    target_level = level.strip().upper() if level else None
    for ex in executions:
        for entry in ex.get("logs", []):
            if target_level and str(entry.get("level", "")).upper() != target_level:
                continue
            flattened.append(
                {
                    **entry,
                    "execution_id": ex.get("execution_id"),
                    "agent": ex.get("agent"),
                    "status": ex.get("status"),
                    "duration_ms": ex.get("duration_ms"),
                    "model_used": ex.get("model_used"),
                }
            )
    flattened.sort(key=lambda x: str(x.get("timestamp", "")), reverse=True)
    return {"total": len(flattened[:limit]), "logs": flattened[:limit]}


@router.get("/{agent_type}", summary="Inspect single registered agent spec, metrics, and recent runs")
def get_agent_detail(agent_type: str) -> dict[str, Any]:
    clean_type = agent_type.strip().lower()
    spec = get_registered_agent(clean_type)
    if not spec:
        raise HTTPException(status_code=404, detail=f"Agent '{agent_type}' is not registered")
    metrics = get_agent_metrics(clean_type)
    by_agent = metrics.get("by_agent", [])
    recent = get_recent_executions(agent_type=clean_type, limit=25)
    return {
        "agent": spec.model_dump(),
        "metrics": by_agent[0] if by_agent else {
            "agent_type": clean_type,
            "total_runs": 0,
            "success_runs": 0,
            "failed_runs": 0,
            "total_tokens": 0,
            "total_cost_usd": 0.0,
            "avg_duration_ms": 0.0,
            "success_rate": 0.0,
            "last_run_at": None,
        },
        "recent_executions": recent,
    }


@router.patch("/{agent_type}", summary="Update configuration overrides for a registered agent")
def patch_agent_config(
    agent_type: str,
    patch: AgentConfigPatch,
    x_user_role: str | None = Header(default=None, alias="x-user-role"),
) -> dict[str, Any]:
    if (x_user_role or "").strip().upper() in ("VIEWER", "GUEST"):
        raise HTTPException(status_code=403, detail="Read-only role cannot modify agent configuration")
    clean_type = agent_type.strip().lower()
    updated = update_agent_config(clean_type, patch)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Agent '{agent_type}' is not registered")
    return {"agent": updated.model_dump()}
