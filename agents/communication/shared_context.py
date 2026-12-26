"""Versioned shared workflow execution context with conflict detection and restart recovery."""

from __future__ import annotations

import copy
import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

from agents.communication.exceptions import StateConflictError, UnauthorizedMessageError


class SharedWorkflowContext(BaseModel):
    workflow_id: str
    execution_id: str
    organization_id: str
    user_id: str
    version: int = 1
    user_problem: str = ""
    problem_interpretation: dict[str, Any] = Field(default_factory=dict)
    intent: dict[str, Any] = Field(default_factory=dict)
    domain: dict[str, Any] = Field(default_factory=dict)
    complexity: dict[str, Any] = Field(default_factory=dict)
    selected_agents: list[str] = Field(default_factory=list)
    workflow_dag: dict[str, Any] = Field(default_factory=dict)
    agent_outputs: dict[str, Any] = Field(default_factory=dict)
    retrieved_evidence: list[dict[str, Any]] = Field(default_factory=list)
    decisions: list[dict[str, Any]] = Field(default_factory=list)
    validation_results: dict[str, Any] = Field(default_factory=dict)
    errors: list[dict[str, Any]] = Field(default_factory=list)
    execution_metrics: dict[str, Any] = Field(default_factory=dict)
    final_result: dict[str, Any] = Field(default_factory=dict)
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class SharedContextStore:
    """Thread-safe versioned state store with optional disk persistence for restart recovery."""

    def __init__(self, persist_dir: Path | None = None) -> None:
        self._lock = threading.RLock()
        self._contexts: dict[str, SharedWorkflowContext] = {}
        self._history: dict[str, list[dict[str, Any]]] = {}
        self._persist_dir = persist_dir
        if self._persist_dir is not None:
            self._persist_dir.mkdir(parents=True, exist_ok=True)
            self._load_persisted()

    def _load_persisted(self) -> None:
        if self._persist_dir is None:
            return
        for f in self._persist_dir.glob("*.json"):
            try:
                ctx = SharedWorkflowContext.model_validate_json(f.read_text(encoding="utf-8"))
                self._contexts[ctx.execution_id] = ctx
            except Exception:
                continue

    def _save(self, ctx: SharedWorkflowContext) -> None:
        if self._persist_dir is None:
            return
        target = self._persist_dir / f"{ctx.execution_id}.json"
        target.write_text(ctx.model_dump_json(indent=2), encoding="utf-8")

    def create(self, ctx: SharedWorkflowContext) -> SharedWorkflowContext:
        with self._lock:
            self._contexts[ctx.execution_id] = ctx
            self._history[ctx.execution_id] = [copy.deepcopy(ctx.model_dump())]
            self._save(ctx)
            return ctx

    def get(self, execution_id: str, *, organization_id: str | None = None) -> SharedWorkflowContext | None:
        with self._lock:
            ctx = self._contexts.get(execution_id)
            if ctx is None:
                return None
            if organization_id and ctx.organization_id != organization_id:
                raise UnauthorizedMessageError("Organization isolation violation on shared workflow state.")
            return ctx

    def update(
        self,
        execution_id: str,
        *,
        expected_version: int,
        organization_id: str | None = None,
        patch: dict[str, Any],
    ) -> SharedWorkflowContext:
        with self._lock:
            ctx = self.get(execution_id, organization_id=organization_id)
            if ctx is None:
                raise KeyError(f"Execution '{execution_id}' not found.")
            if ctx.version != expected_version:
                raise StateConflictError(
                    f"Version conflict on execution '{execution_id}': expected {expected_version}, actual {ctx.version}."
                )
            data = ctx.model_dump()
            for k, v in patch.items():
                if k in {"workflow_id", "execution_id", "organization_id", "user_id", "version"}:
                    continue
                if k in data:
                    data[k] = v
            data["version"] = ctx.version + 1
            data["updated_at"] = datetime.now(timezone.utc).isoformat()
            updated = SharedWorkflowContext.model_validate(data)
            self._contexts[execution_id] = updated
            self._history.setdefault(execution_id, []).append(copy.deepcopy(updated.model_dump()))
            self._save(updated)
            return updated

    def get_history(self, execution_id: str, *, organization_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            self.get(execution_id, organization_id=organization_id)
            return list(self._history.get(execution_id, []))
