from __future__ import annotations

from fastapi import APIRouter, Header, HTTPException, Query

from schemas.orchestration import (
    AwseExecutionSummary,
    OrchestrationRequest,
    OrchestrationResponse,
    SolutionReport,
)
from services.orchestration_service import (
    build_orchestration,
    cancel_execution,
    execute_orchestration,
    generate_solution_report,
    get_execution_detail,
    list_executions_history,
    retry_execution,
)

router = APIRouter(prefix="/orchestration", tags=["orchestration"])


@router.post("/plan", response_model=OrchestrationResponse)
def create_orchestration_plan(
    request: OrchestrationRequest,
    x_user_id: str | None = Header(default=None, alias="x-user-id"),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
) -> OrchestrationResponse:
    return build_orchestration(request, user_id=x_user_id, org_id=x_org_id)


@router.post("/execute", response_model=OrchestrationResponse)
def execute_agent_council(
    request: OrchestrationRequest,
    x_user_id: str | None = Header(default=None, alias="x-user-id"),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
) -> OrchestrationResponse:
    return execute_orchestration(request, user_id=x_user_id, org_id=x_org_id)


@router.post("/report", response_model=SolutionReport)
def create_solution_report(
    request: OrchestrationRequest,
    x_user_id: str | None = Header(default=None, alias="x-user-id"),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
) -> SolutionReport:
    return generate_solution_report(request, user_id=x_user_id, org_id=x_org_id)


@router.get("/executions", response_model=list[AwseExecutionSummary])
def list_awse_runs(
    limit: int = Query(default=30, ge=1, le=100),
    domain: str | None = Query(default=None),
    status: str | None = Query(default=None),
    x_org_id: str | None = Header(default=None, alias="x-org-id"),
) -> list[AwseExecutionSummary]:
    return list_executions_history(limit=limit, domain=domain, status=status, org_id=x_org_id)


@router.get("/executions/{execution_id}", response_model=OrchestrationResponse)
def get_awse_run(execution_id: str) -> OrchestrationResponse:
    detail = get_execution_detail(execution_id)
    if not detail:
        raise HTTPException(status_code=404, detail=f"AWSE execution '{execution_id}' not found")
    return detail


@router.post("/executions/{execution_id}/cancel", response_model=OrchestrationResponse)
def cancel_awse_run(execution_id: str) -> OrchestrationResponse:
    res = cancel_execution(execution_id)
    if not res:
        raise HTTPException(status_code=404, detail=f"AWSE execution '{execution_id}' not found")
    return res


@router.post("/executions/{execution_id}/retry", response_model=OrchestrationResponse)
def retry_awse_run(execution_id: str) -> OrchestrationResponse:
    res = retry_execution(execution_id)
    if not res:
        raise HTTPException(status_code=404, detail=f"AWSE execution '{execution_id}' not found")
    return res
