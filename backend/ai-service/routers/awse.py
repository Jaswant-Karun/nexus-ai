"""Router — NEXUS Independent Adaptive Workflow Synthesis Engine (AWSE)."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

_PROJECT_ROOT = Path(__file__).resolve().parents[3]
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))
_AGENTS_DIR = _PROJECT_ROOT / "agents"
if str(_AGENTS_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENTS_DIR))
import agents as _agents_pkg  # noqa: E402
if str(_AGENTS_DIR) not in _agents_pkg.__path__:
    _agents_pkg.__path__.append(str(_AGENTS_DIR))

from agents.communication.exceptions import CommunicationError  # noqa: E402
from awse.engine import get_awse_engine  # noqa: E402
from awse.schemas import AwseWorkflowPlan, ExecutionMode  # noqa: E402

router = APIRouter(prefix="/awse", tags=["AWSE"])


class AwseTaskRequest(BaseModel):
    task: str = Field(min_length=2, max_length=25_000)
    constraints: list[str] = Field(default_factory=list, max_length=20)
    mode: ExecutionMode = "execute"
    approved: bool = False


def _parse_permissions(raw: str | None) -> set[str] | None:
    if not raw or not raw.strip():
        return None
    return {p.strip() for p in raw.split(",") if p.strip()}


@router.get("/health", summary="Check AWSE readiness, trained model status, and coordinator health")
def awse_health() -> dict[str, Any]:
    eng = get_awse_engine()
    task_status = eng.task_models.get_status()
    agents = eng.coordinator.discover_agents()
    return {
        "status": "healthy",
        "independent_mode": True,
        "external_ai_required": False,
        "specialized_models_installed": sum(1 for m in task_status["models"] if m["installed"]),
        "registered_agents": len(agents),
        "enabled_agents": sum(1 for a in agents if a["enabled"]),
    }


@router.post("/analyze", summary="Interpret task and extract structured requirements")
def awse_analyze(req: AwseTaskRequest) -> dict[str, Any]:
    understanding, requirements = get_awse_engine().analyze(req.task, explicit_constraints=req.constraints)
    return {
        "understanding": understanding.model_dump(),
        "requirements": requirements.model_dump(),
    }


@router.post("/plan", summary="Synthesize and validate a dynamic AWSE workflow DAG")
def awse_plan(
    req: AwseTaskRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
    x_permissions: str | None = Header(default=None, alias="x-permissions"),
) -> dict[str, Any]:
    rec = get_awse_engine().plan(
        task_text=req.task,
        organization_id=x_org_id,
        user_id=x_user_id,
        explicit_constraints=req.constraints,
        caller_permissions=_parse_permissions(x_permissions),
        mode=req.mode,
    )
    return rec.model_dump()


@router.post("/validate", summary="Validate an AWSE workflow DAG without executing")
def awse_validate(
    plan: AwseWorkflowPlan,
    x_permissions: str | None = Header(default=None, alias="x-permissions"),
) -> dict[str, Any]:
    report = get_awse_engine().validate_plan(plan, caller_permissions=_parse_permissions(x_permissions))
    return report.model_dump()


@router.post("/execute", summary="Synthesize, validate, and execute workflow through Milestone 5 coordinator")
def awse_execute(
    req: AwseTaskRequest,
    x_org_id: str = Header(default="default", alias="x-org-id"),
    x_user_id: str = Header(default="system", alias="x-user-id"),
    x_permissions: str | None = Header(default=None, alias="x-permissions"),
) -> dict[str, Any]:
    rec = get_awse_engine().execute(
        task_text=req.task,
        organization_id=x_org_id,
        user_id=x_user_id,
        explicit_constraints=req.constraints,
        caller_permissions=_parse_permissions(x_permissions),
        mode=req.mode,
        approved=req.approved,
    )
    return rec.model_dump()


@router.get("/workflows", summary="List organization-scoped AWSE workflows")
def awse_list_workflows(x_org_id: str = Header(default="default", alias="x-org-id")) -> dict[str, Any]:
    items = get_awse_engine().list_workflows(organization_id=x_org_id)
    return {"count": len(items), "workflows": [w.model_dump() for w in items]}


@router.get("/workflows/{workflow_id}", summary="Get AWSE workflow plan and execution record")
def awse_get_workflow(
    workflow_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        rec = get_awse_engine().get_workflow(workflow_id, organization_id=x_org_id)
    except CommunicationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    if not rec:
        raise HTTPException(status_code=404, detail=f"Workflow '{workflow_id}' not found.")
    return rec.model_dump()


@router.get("/workflows/{workflow_id}/explanation", summary="Get user-readable AWSE planning explanation")
def awse_get_explanation(
    workflow_id: str,
    x_org_id: str = Header(default="default", alias="x-org-id"),
) -> dict[str, Any]:
    try:
        exp = get_awse_engine().get_explanation(workflow_id, organization_id=x_org_id)
    except CommunicationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    if not exp:
        raise HTTPException(status_code=404, detail=f"Workflow '{workflow_id}' not found.")
    return exp.model_dump()
