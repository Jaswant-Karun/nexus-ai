from __future__ import annotations

import json
import os
from urllib import error, request

from fastapi import HTTPException

from schemas.model import ModelRequest, ModelResponse


_LOCAL_OPENER = request.build_opener(request.ProxyHandler({}))


def _ai_service_url() -> str:
    return os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8001").rstrip("/")


def list_models() -> list[dict[str, str]]:
    try:
        req = request.Request(f"{_ai_service_url()}/api/v1/models?verify=false")
        with _LOCAL_OPENER.open(req, timeout=3) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            models = data.get("models") or []
            return [
                {
                    "id": str(m.get("id", "nexus-local-llm")),
                    "name": str(m.get("name", "NEXUS Local LLM")),
                    "provider": "nexus-local",
                    "status": "READY" if m.get("available") else "LOCAL_MODEL_NOT_AVAILABLE",
                }
                for m in models
            ]
    except Exception:
        return [
            {
                "id": os.getenv("NEXUS_DEFAULT_LOCAL_MODEL", "nexus-local-llm"),
                "name": "NEXUS Local LLM",
                "provider": "nexus-local",
                "status": "LOCAL_MODEL_NOT_AVAILABLE",
            }
        ]


def complete_model_request(payload: ModelRequest) -> ModelResponse:
    """Delegate model completion strictly to the internal NEXUS AI Service (no external AI APIs)."""
    body = json.dumps({
        "model": payload.model or "auto",
        "messages": [message.model_dump() for message in payload.messages],
        "temperature": payload.temperature,
        "max_tokens": payload.max_tokens,
    }).encode("utf-8")
    req = request.Request(
        f"{_ai_service_url()}/api/v1/models/complete",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with _LOCAL_OPENER.open(req, timeout=60) as response:
            result = json.loads(response.read().decode("utf-8"))
    except error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise HTTPException(
            status_code=exc.code if exc.code in (400, 422, 503) else 503,
            detail=detail[:500] or "LOCAL_MODEL_NOT_AVAILABLE",
        ) from exc
    except (error.URLError, TimeoutError) as exc:
        raise HTTPException(
            status_code=503,
            detail="LOCAL_MODEL_NOT_AVAILABLE: NEXUS AI Service local engine is unavailable.",
        ) from exc

    return ModelResponse(
        model=str(result.get("model", "nexus-local-llm")),
        provider="nexus-local",
        content=str(result.get("content", "")),
        input_tokens=result.get("prompt_tokens"),
        output_tokens=result.get("completion_tokens"),
        total_tokens=result.get("total_tokens"),
    )
