"""NEXUS AI — BaseSpecializedAgent runtime with validation, timeout, retries, logging, and persistence."""

from __future__ import annotations

import logging
import sys
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutureTimeoutError
from pathlib import Path
from typing import Any

# Ensure backend/ai-service is importable for unified provider gateway
_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2] / "backend" / "ai-service"
if str(_AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_AI_SERVICE_ROOT))

from providers.base import ProviderError, ProviderResponse  # noqa: E402
from providers.client import complete, complete_json  # noqa: E402
from shared.contracts import (  # noqa: E402
    AgentExecutionResult,
    AgentInput,
    AgentLogEntry,
    AgentSpec,
)
from shared.store import record_execution  # noqa: E402

_LOGGER = logging.getLogger("nexus.agents")


class BaseSpecializedAgent:
    """Common execution harness shared by all 13 NEXUS AI specialized agents."""

    agent_type: str = "base"
    version: str = "2.0.0"

    def __init__(
        self,
        *,
        spec: AgentSpec,
        model: str | None = None,
        temperature: float | None = None,
    ) -> None:
        self.spec = spec
        self.model = (
            model.strip()
            if isinstance(model, str) and model.strip()
            else spec.model_requirements.default_model
        )
        self.temperature = (
            temperature if temperature is not None else spec.temperature
        )
        self.history: list[dict[str, str]] = []
        self._last_meta: dict[str, Any] = {}
        self._logs: list[AgentLogEntry] = []

    def _log(
        self,
        event: str,
        message: str,
        *,
        level: str = "INFO",
        metadata: dict[str, Any] | None = None,
    ) -> None:
        entry = AgentLogEntry(
            level=level,  # type: ignore[arg-type]
            event=event,
            message=message,
            agent_type=self.spec.type,
            metadata=metadata or {},
        )
        self._logs.append(entry)
        log_fn = getattr(_LOGGER, level.lower(), _LOGGER.info)
        log_fn("[%s] %s: %s %s", self.spec.type, event, message, metadata or "")

    def llm_chat(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
        timeout_s: float | None = None,
    ) -> ProviderResponse:
        target_model = (model or self.model or "auto").strip() or "auto"
        temp = temperature if temperature is not None else self.temperature
        resp = complete(
            messages,
            model=target_model,
            temperature=temp,
            max_tokens=max_tokens,
            task_type=self.spec.model_requirements.preferred_task_type,
            timeout_s=timeout_s or self.spec.policy.timeout_seconds,
        )
        self._accumulate_meta(resp)
        return resp

    def llm_json(
        self,
        messages: list[dict[str, str]],
        *,
        model: str | None = None,
        temperature: float | None = None,
        max_tokens: int = 2048,
        timeout_s: float | None = None,
    ) -> tuple[dict[str, Any] | list[Any], ProviderResponse]:
        target_model = (model or self.model or "auto").strip() or "auto"
        temp = temperature if temperature is not None else self.temperature
        parsed, resp = complete_json(
            messages,
            model=target_model,
            temperature=temp,
            max_tokens=max_tokens,
            task_type=self.spec.model_requirements.preferred_task_type,
            timeout_s=timeout_s or self.spec.policy.timeout_seconds,
        )
        self._accumulate_meta(resp)
        return parsed, resp

    def _accumulate_meta(self, resp: ProviderResponse) -> None:
        self._last_meta = {
            "model_used": resp.model,
            "provider_used": resp.provider,
            "tokens_used": int(self._last_meta.get("tokens_used", 0)) + resp.total_tokens,
            "cost_usd": round(float(self._last_meta.get("cost_usd", 0.0)) + resp.cost_usd, 6),
            "fallback_used": bool(self._last_meta.get("fallback_used", False) or resp.fell_back),
        }

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        raise NotImplementedError("Subclasses must implement _run_impl(req: AgentInput)")

    def _check_permissions(self, caller_permissions: list[str]) -> str | None:
        if not caller_permissions:
            return None  # internal/admin direct invocation without explicit scope restriction
        if "*" in caller_permissions or "full_access" in caller_permissions:
            return None
        required = set(self.spec.permissions)
        missing = [p for p in required if p not in caller_permissions]
        if missing:
            return f"Missing required agent permission(s): {', '.join(missing)}"
        return None

    def execute(
        self,
        payload: AgentInput | dict[str, Any],
        *,
        user_id: str | None = None,
        org_id: str | None = None,
        persist: bool = True,
    ) -> AgentExecutionResult:
        execution_id = f"exec_{uuid.uuid4().hex[:12]}"
        self._logs = []
        self._last_meta = {}
        started = time.perf_counter()

        try:
            req = payload if isinstance(payload, AgentInput) else AgentInput.model_validate(payload)
        except Exception as exc:
            err_result = AgentExecutionResult(
                execution_id=execution_id,
                agent=self.spec.folder,
                agent_type=self.spec.type,
                version=self.spec.version,
                task=str(payload.get("task", "") if isinstance(payload, dict) else ""),
                status="failed",
                success=False,
                error=f"Input validation error: {exc}",
                duration_ms=round((time.perf_counter() - started) * 1000, 2),
                logs=[
                    AgentLogEntry(
                        level="ERROR",
                        event="agent.validation_error",
                        message=str(exc),
                        agent_type=self.spec.type,
                    )
                ],
            )
            if persist:
                record_execution(err_result.model_dump(), user_id=user_id, org_id=org_id)
            return err_result

        if not self.spec.enabled:
            self._log("agent.disabled", "Agent is disabled in registry", level="WARNING")
            disabled_res = AgentExecutionResult(
                execution_id=execution_id,
                agent=self.spec.folder,
                agent_type=self.spec.type,
                version=self.spec.version,
                task=req.task,
                status="disabled",
                success=False,
                error=f"Agent '{self.spec.type}' is currently disabled.",
                duration_ms=round((time.perf_counter() - started) * 1000, 2),
                logs=self._logs,
            )
            if persist:
                record_execution(disabled_res.model_dump(), user_id=user_id, org_id=org_id)
            return disabled_res

        perm_err = self._check_permissions(req.caller_permissions)
        if perm_err:
            self._log("agent.forbidden", perm_err, level="WARNING")
            forbidden_res = AgentExecutionResult(
                execution_id=execution_id,
                agent=self.spec.folder,
                agent_type=self.spec.type,
                version=self.spec.version,
                task=req.task,
                status="forbidden",
                success=False,
                error=perm_err,
                duration_ms=round((time.perf_counter() - started) * 1000, 2),
                logs=self._logs,
            )
            if persist:
                record_execution(forbidden_res.model_dump(), user_id=user_id, org_id=org_id)
            return forbidden_res

        if req.model and req.model.strip():
            self.model = req.model.strip()
        if req.temperature is not None:
            self.temperature = req.temperature

        timeout_s = req.timeout_seconds or self.spec.policy.timeout_seconds
        max_retries = req.max_retries if req.max_retries is not None else self.spec.policy.max_retries
        backoff_s = self.spec.policy.backoff_seconds

        self._log(
            "agent.started",
            f"Executing task with model={self.model} timeout={timeout_s}s max_retries={max_retries}",
            metadata={"model": self.model, "strategy": req.strategy},
        )

        retries_used = 0
        last_error: Exception | None = None
        timed_out = False

        for attempt in range(max_retries + 1):
            try:
                with ThreadPoolExecutor(max_workers=1) as pool:
                    fut = pool.submit(self._run_impl, req)
                    raw = fut.result(timeout=timeout_s)

                answer = ""
                for key in (
                    "answer",
                    "summary",
                    "research",
                    "review",
                    "code",
                    "content",
                    "feedback",
                    "comparison",
                ):
                    if raw.get(key):
                        answer = str(raw[key])
                        break
                if not answer and raw.get("recommendations"):
                    recs = raw["recommendations"]
                    answer = "\n".join(
                        f"{r.get('rank', i + 1)}. {r.get('text', '')} (score: {r.get('score', 0)})"
                        for i, r in enumerate(recs)
                    )
                if not answer and raw.get("subtasks"):
                    subtasks = raw["subtasks"]
                    answer = "Execution Plan:\n" + "\n".join(
                        f"{i + 1}. [{str(t.get('agent_role', 'worker')).upper()}] {t.get('title', '')} — {t.get('description', '')}"
                        for i, t in enumerate(subtasks)
                    )

                duration_ms = round((time.perf_counter() - started) * 1000, 2)
                tokens_used = int(raw.get("tokens_used", self._last_meta.get("tokens_used", 0)))
                model_used = str(
                    self._last_meta.get("model_used")
                    or raw.get("model")
                    or self.model
                )
                provider_used = str(self._last_meta.get("provider_used") or raw.get("provider") or "local")
                cost_usd = float(self._last_meta.get("cost_usd", 0.0))
                fallback_used = bool(self._last_meta.get("fallback_used", False))

                self._log(
                    "agent.completed",
                    f"Completed in {duration_ms}ms",
                    metadata={
                        "model_used": model_used,
                        "provider_used": provider_used,
                        "tokens_used": tokens_used,
                        "retries": retries_used,
                    },
                )

                result = AgentExecutionResult(
                    execution_id=execution_id,
                    agent=self.spec.folder,
                    agent_type=self.spec.type,
                    version=self.spec.version,
                    task=req.task,
                    status="completed",
                    success=True,
                    answer=answer,
                    data=raw,
                    model_used=model_used,
                    provider_used=provider_used,
                    tokens_used=tokens_used,
                    cost_usd=cost_usd,
                    duration_ms=duration_ms,
                    retries=retries_used,
                    fallback_used=fallback_used,
                    logs=self._logs,
                )
                if persist:
                    record_execution(result.model_dump(), user_id=user_id, org_id=org_id)
                return result

            except FutureTimeoutError as exc:
                timed_out = True
                last_error = TimeoutError(f"Agent execution timed out after {timeout_s}s")
                self._log("agent.timeout", str(last_error), level="WARNING", metadata={"attempt": attempt + 1})
                if attempt < max_retries:
                    retries_used += 1
                    time.sleep(backoff_s * (2**attempt))
                    continue
                break
            except ProviderError as exc:
                last_error = exc
                self._log(
                    "agent.provider_error",
                    exc.message,
                    level="WARNING",
                    metadata={"status_code": exc.status_code, "reason": exc.reason, "attempt": attempt + 1},
                )
                if exc.retryable and attempt < max_retries:
                    retries_used += 1
                    time.sleep(backoff_s * (2**attempt))
                    continue
                break
            except Exception as exc:
                last_error = exc
                self._log("agent.error", str(exc), level="ERROR", metadata={"attempt": attempt + 1})
                if attempt < max_retries:
                    retries_used += 1
                    time.sleep(backoff_s * (2**attempt))
                    continue
                break

        if req.raise_on_error and not self.spec.policy.isolate_failures and last_error is not None:
            raise last_error

        duration_ms = round((time.perf_counter() - started) * 1000, 2)
        status: Any = "timeout" if timed_out else "failed"
        err_msg = str(last_error) if last_error else "Unknown agent execution failure"
        failed_res = AgentExecutionResult(
            execution_id=execution_id,
            agent=self.spec.folder,
            agent_type=self.spec.type,
            version=self.spec.version,
            task=req.task,
            status=status,
            success=False,
            error=err_msg,
            model_used=str(self._last_meta.get("model_used") or self.model),
            provider_used=str(self._last_meta.get("provider_used") or "none"),
            tokens_used=int(self._last_meta.get("tokens_used", 0)),
            cost_usd=float(self._last_meta.get("cost_usd", 0.0)),
            duration_ms=duration_ms,
            retries=retries_used,
            fallback_used=bool(self._last_meta.get("fallback_used", False)),
            logs=self._logs,
        )
        if persist:
            record_execution(failed_res.model_dump(), user_id=user_id, org_id=org_id)
        return failed_res

    def reset(self) -> None:
        self.history.clear()
