"""SQLite persistence store for AWSE workflow plans, execution history, cancellation, and reports."""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from schemas.orchestration import AwseExecutionSummary, OrchestrationResponse, SolutionReport

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / ".nexus_awse.db"
_LOCK = threading.RLock()


def _db_path() -> Path:
    configured = os.getenv("AWSE_DB_PATH", "").strip()
    return Path(configured) if configured else _DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=5.0)
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS awse_executions (
            execution_id TEXT PRIMARY KEY,
            workflow_id TEXT NOT NULL,
            request_id TEXT NOT NULL,
            user_id TEXT,
            org_id TEXT,
            problem TEXT NOT NULL,
            domain TEXT NOT NULL,
            complexity TEXT NOT NULL,
            status TEXT NOT NULL,
            validation_status TEXT NOT NULL,
            confidence INTEGER NOT NULL,
            cancelled INTEGER NOT NULL DEFAULT 0,
            start_time TEXT NOT NULL,
            end_time TEXT,
            request_json TEXT NOT NULL,
            response_json TEXT NOT NULL,
            report_json TEXT,
            updated_at TEXT NOT NULL
        )
        """
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_awse_updated ON awse_executions (updated_at DESC)"
    )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_awse_request ON awse_executions (request_id)"
    )
    conn.commit()
    return conn


def save_awse_execution(
    response: OrchestrationResponse,
    *,
    request_payload: dict[str, Any] | None = None,
    report: SolutionReport | None = None,
) -> None:
    now_iso = datetime.now(UTC).isoformat()
    resolved_report = report or response.report
    with _LOCK, closing(_connect()) as conn:
        existing = conn.execute(
            "SELECT request_json, report_json, cancelled FROM awse_executions WHERE execution_id = ?",
            (response.execution.execution_id,),
        ).fetchone()

        req_json = (
            json.dumps(request_payload, default=str)
            if request_payload is not None
            else (str(existing["request_json"]) if existing else json.dumps({"problem": response.problem}))
        )
        rep_json = (
            resolved_report.model_dump_json()
            if resolved_report is not None
            else (str(existing["report_json"]) if existing and existing["report_json"] else None)
        )
        cancelled_flag = 1 if (response.execution.cancelled or (existing and existing["cancelled"] == 1)) else 0

        conn.execute(
            """
            INSERT OR REPLACE INTO awse_executions (
                execution_id, workflow_id, request_id, user_id, org_id,
                problem, domain, complexity, status, validation_status,
                confidence, cancelled, start_time, end_time,
                request_json, response_json, report_json, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                response.execution.execution_id,
                response.execution.workflow_id,
                response.request_id,
                response.user_id,
                response.org_id,
                response.problem,
                response.domain,
                response.complexity,
                response.execution.status,
                response.validation_status,
                int(response.confidence),
                cancelled_flag,
                response.execution.start_time,
                response.execution.end_time,
                req_json,
                response.model_dump_json(),
                rep_json,
                now_iso,
            ),
        )
        conn.commit()


def mark_cancelled(execution_id: str) -> OrchestrationResponse | None:
    now_iso = datetime.now(UTC).isoformat()
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT response_json FROM awse_executions WHERE execution_id = ? OR request_id = ?",
            (execution_id, execution_id),
        ).fetchone()
        if not row:
            return None
        resp = OrchestrationResponse.model_validate_json(row["response_json"])
        if resp.execution.status in {"completed", "failed", "completed_with_warnings"}:
            return resp
        updated_nodes = [
            node.model_copy(
                update={
                    "status": "cancelled" if node.status in {"planned", "running", "retrying"} else node.status,
                }
            )
            for node in resp.workflow
        ]
        cancelled_ids = [n.id for n in updated_nodes if n.status == "cancelled"]
        updated_exec = resp.execution.model_copy(
            update={
                "status": "cancelled",
                "current_node": None,
                "cancelled_nodes": cancelled_ids,
                "end_time": resp.execution.end_time or now_iso,
                "cancelled": True,
                "final_output": resp.execution.final_output or "Execution cancelled by user.",
            }
        )
        updated_resp = resp.model_copy(update={"workflow": updated_nodes, "execution": updated_exec})
        conn.execute(
            """
            UPDATE awse_executions
            SET cancelled = 1, status = 'cancelled', end_time = ?, response_json = ?, updated_at = ?
            WHERE execution_id = ?
            """,
            (updated_exec.end_time, updated_resp.model_dump_json(), now_iso, resp.execution.execution_id),
        )
        conn.commit()
        return updated_resp


def is_execution_cancelled(execution_id: str) -> bool:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT cancelled FROM awse_executions WHERE execution_id = ?",
            (execution_id,),
        ).fetchone()
        return bool(row and row["cancelled"] == 1)


def get_awse_execution(execution_id: str) -> tuple[OrchestrationResponse, dict[str, Any]] | None:
    with _LOCK, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT response_json, request_json, report_json FROM awse_executions WHERE execution_id = ? OR request_id = ?",
            (execution_id, execution_id),
        ).fetchone()
        if not row:
            return None
        resp = OrchestrationResponse.model_validate_json(row["response_json"])
        if resp.report is None and row["report_json"]:
            resp = resp.model_copy(update={"report": SolutionReport.model_validate_json(row["report_json"])})
        req_data = json.loads(row["request_json"] or "{}")
        return resp, req_data if isinstance(req_data, dict) else {}


def list_awse_executions(
    *,
    limit: int = 30,
    domain: str | None = None,
    status: str | None = None,
    org_id: str | None = None,
) -> list[AwseExecutionSummary]:
    clauses: list[str] = []
    params: list[Any] = []
    if domain:
        clauses.append("LOWER(domain) = ?")
        params.append(domain.strip().lower())
    if status:
        clauses.append("LOWER(status) = ?")
        params.append(status.strip().lower())
    if org_id:
        clauses.append("(org_id = ? OR org_id IS NULL)")
        params.append(org_id)

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(limit, 100)))

    with _LOCK, closing(_connect()) as conn:
        rows = conn.execute(
            f"""
            SELECT execution_id, workflow_id, request_id, problem, domain, complexity,
                   status, validation_status, confidence, start_time, end_time,
                   response_json, report_json
            FROM awse_executions
            {where}
            ORDER BY updated_at DESC
            LIMIT ?
            """,
            params,
        ).fetchall()

    items: list[AwseExecutionSummary] = []
    for row in rows:
        resp = OrchestrationResponse.model_validate_json(row["response_json"])
        items.append(
            AwseExecutionSummary(
                execution_id=row["execution_id"],
                workflow_id=row["workflow_id"],
                request_id=row["request_id"],
                problem=row["problem"],
                domain=row["domain"],
                complexity=row["complexity"],
                status=row["status"],
                validation_status=row["validation_status"],
                confidence=int(row["confidence"]),
                total_nodes=len(resp.workflow),
                completed_nodes=len(resp.execution.completed_nodes),
                failed_nodes=len(resp.execution.failed_nodes),
                start_time=row["start_time"],
                end_time=row["end_time"],
                has_report=bool(row["report_json"] or resp.report is not None),
                selected_agents=[a.agent_type or a.name for a in resp.selected_agents] or [a.name for a in resp.agents],
            )
        )
    return items
