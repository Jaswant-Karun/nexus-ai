"""Router — NEXUS Local Model Engine Registry, Lifecycle, Inference, and Diagnostics."""

from __future__ import annotations

import json
import os
from dataclasses import asdict
from typing import Any

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from local_engine.engine import get_local_engine
from local_engine.exceptions import LocalEngineError
from local_engine.health import sanitize_health_dict
from local_engine.task_models import get_task_model_registry
from providers.client import complete, get_provider_health, list_verified_models
from providers.registry import get_configured_priority
from providers.usage import get_usage_tracker

router = APIRouter(prefix="/models", tags=["Models"])


def _require_admin(request: Request) -> dict[str, Any]:
    auth_header = request.headers.get("authorization", "")
    token = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required for model management.")
    secret = os.getenv("JWT_SECRET", "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="JWT_SECRET is not configured on AI service.")
    try:
        payload = jwt.decode(token, secret, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired token.") from exc

    role = str(payload.get("role", "")).upper()
    if role not in {"ADMIN", "SYSTEM"}:
        raise HTTPException(status_code=403, detail="Admin role required for local model lifecycle operations.")
    return payload


class UnifiedChatMessage(BaseModel):
    role: str = Field(pattern="^(system|user|assistant|tool)$")
    content: str = Field(min_length=1)


class UnifiedCompletionRequest(BaseModel):
    model: str = "auto"
    messages: list[UnifiedChatMessage] = Field(min_length=1)
    temperature: float = Field(default=0.4, ge=0.0, le=2.0)
    max_tokens: int = Field(default=512, ge=1, le=8192)
    task_type: str = "general"
    provider: str | None = None
    response_format: str = Field(default="text", pattern="^(text|json)$")


class LoadModelRequest(BaseModel):
    model_id: str = Field(default="auto", min_length=1, max_length=128)


@router.get("", summary="List local model registry and installed status")
def list_registered_models(include_embeddings: bool = True, verify: bool = False) -> dict[str, Any]:
    engine_health = sanitize_health_dict(get_local_engine().get_health())
    health = get_provider_health(check_live=verify)
    models = list_verified_models(include_embeddings=include_embeddings, check_live=verify)
    return {
        "auto": True,
        "priority": get_configured_priority(),
        "providers": [asdict(h) for h in health],
        "models": engine_health["models"] or models,
        "local_engine": engine_health,
    }


@router.get("/health", summary="Inspect NEXUS Local Model Engine readiness without exposing paths")
def inspect_provider_health(live: bool = True) -> dict[str, Any]:
    engine_health = sanitize_health_dict(get_local_engine().get_health())
    health = get_provider_health(check_live=live)
    return {
        "status": engine_health["status"],
        "error_code": engine_health["error_code"],
        "message": engine_health["message"],
        "priority": get_configured_priority(),
        "providers": [asdict(h) for h in health],
        "local_engine": engine_health,
        "usage": get_usage_tracker().get_summary(),
    }


@router.get("/diagnostics", summary="Admin-only local inference resource diagnostics")
def get_diagnostics(_admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    engine = get_local_engine()
    return {
        "health": sanitize_health_dict(engine.get_health()),
        "resources": engine.resources.get_snapshot(),
    }


@router.get("/usage", summary="Get aggregated local token usage metrics")
def read_usage_metrics() -> dict[str, Any]:
    return get_usage_tracker().get_summary()


@router.post("/load", summary="Load a registered local GGUF model (Admin only)")
def load_local_model(req: LoadModelRequest, _admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    try:
        return get_local_engine().load_model(req.model_id)
    except LocalEngineError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc


@router.post("/unload", summary="Unload active local model from RAM (Admin only)")
def unload_local_model(_admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    return get_local_engine().unload_model()


@router.post("/complete", summary="Execute local completion via NEXUS Local Model Engine")
def run_unified_completion(req: UnifiedCompletionRequest) -> dict[str, Any]:
    msgs = [{"role": m.role, "content": m.content} for m in req.messages]
    resp = complete(
        msgs,
        model=req.model,
        temperature=req.temperature,
        max_tokens=req.max_tokens,
        task_type=req.task_type,
        provider=req.provider,
    )
    return {
        "content": resp.content,
        "model": resp.model,
        "provider": resp.provider,
        "api_model": resp.api_model,
        "usage": {
            "prompt_tokens": resp.prompt_tokens,
            "completion_tokens": resp.completion_tokens,
            "total_tokens": resp.total_tokens,
            "cost_usd": resp.cost_usd,
        },
        "latency_ms": resp.latency_ms,
        "fell_back": resp.fell_back,
        "finish_reason": resp.finish_reason,
    }


@router.post("/complete-structured", summary="Execute structured JSON completion via NEXUS Local Model Engine")
def run_structured_completion(req: UnifiedCompletionRequest) -> dict[str, Any]:
    msgs = [{"role": m.role, "content": m.content} for m in req.messages]
    try:
        resp = get_local_engine().generate_structured(
            msgs,
            model_id=req.model,
            temperature=req.temperature,
            max_tokens=req.max_tokens,
        )
    except LocalEngineError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
    return {
        "content": resp.content,
        "parsed": resp.parsed_json,
        "model": resp.model_id,
        "provider": "nexus-local",
        "latency_ms": resp.latency_ms,
        "tokens_per_second": resp.tokens_per_second,
    }


@router.post("/stream", summary="Stream local completion via Server-Sent Events")
def stream_local_completion(req: UnifiedCompletionRequest) -> StreamingResponse:
    msgs = [{"role": m.role, "content": m.content} for m in req.messages]

    def _event_iter():
        try:
            for chunk in get_local_engine().stream(
                msgs,
                model_id=req.model,
                temperature=req.temperature,
                max_tokens=req.max_tokens,
            ):
                yield f"data: {json.dumps(asdict(chunk))}\n\n"
        except LocalEngineError as exc:
            yield f"data: {json.dumps({'type': 'error', 'code': exc.code, 'error': exc.message})}\n\n"

    return StreamingResponse(_event_iter(), media_type="text/event-stream")


@router.get("/specialized", summary="Inspect all 7 trained NEXUS specialized intelligence models")
def get_specialized_models() -> dict[str, Any]:
    return get_task_model_registry().get_status()


@router.post("/specialized/load", summary="Load a trained NEXUS specialized model (Admin only)")
def load_specialized_model(req: LoadModelRequest, _admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    try:
        get_task_model_registry().load_classifier(req.model_id)
        return {"loaded": True, "model_id": req.model_id}
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/specialized/unload", summary="Unload a trained NEXUS specialized model (Admin only)")
def unload_specialized_model(req: LoadModelRequest, _admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    unloaded = get_task_model_registry().unload_classifier(req.model_id)
    return {"unloaded": unloaded, "model_id": req.model_id}


@router.post("/specialized/train", summary="Run bounded CPU training for all 7 NEXUS specialized models (Admin only)")
def train_specialized_models(_admin: dict[str, Any] = Depends(_require_admin)) -> dict[str, Any]:
    from training.trainers.train_all import train_and_evaluate_all

    report = train_and_evaluate_all(get_local_engine().config.models_dir)
    return report


@router.get("/{model_id}", summary="Get metadata for a registered local model")
def get_registered_model_info(model_id: str) -> dict[str, Any]:
    try:
        spec = get_local_engine().get_model_info(model_id)
        return asdict(spec)
    except LocalEngineError as exc:
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc
