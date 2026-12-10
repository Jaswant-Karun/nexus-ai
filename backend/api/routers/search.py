from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

_AGENTS_DIR = Path(__file__).resolve().parents[3] / "agents"
if str(_AGENTS_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENTS_DIR))

from shared.search_engine import (  # noqa: E402
    ExternalSearchRequest,
    ExternalSearchResponse,
    SearchValidationError,
    execute_external_search,
)

router = APIRouter()


class CoreSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    top_k: int = Field(default=6, ge=1, le=25)
    provider: str = "auto"
    date_range: Literal["all", "24h", "7d", "30d", "1y"] = "all"
    allowed_domains: list[str] = Field(default_factory=list, max_length=20)
    blocked_domains: list[str] = Field(default_factory=list, max_length=20)
    require_provider: bool = False


@router.post("/search", response_model=ExternalSearchResponse)
def run_external_search(payload: CoreSearchRequest, request: Request) -> ExternalSearchResponse:
    try:
        resp = execute_external_search(
            ExternalSearchRequest(
                query=payload.query,
                top_k=payload.top_k,
                provider=payload.provider,
                date_range=payload.date_range,
                allowed_domains=payload.allowed_domains,
                blocked_domains=payload.blocked_domains,
            )
        )
    except SearchValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if payload.require_provider and resp.provider_status != "ok":
        status_code = 504 if resp.provider_status == "timeout" else 503
        raise HTTPException(status_code=status_code, detail=resp.error or "External search provider unavailable.")

    return resp
