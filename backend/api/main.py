import json
import logging
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import jwt

# ── Load environment variables from root .env before anything else ────────────
for _candidate in [
    Path(__file__).parent / ".env",
    Path(__file__).parent.parent / ".env",
    Path(__file__).parent.parent.parent / ".env",
    Path(__file__).parent.parent.parent / ".env.local",
]:
    if _candidate.exists():
        try:
            from dotenv import load_dotenv

            load_dotenv(_candidate, override=False)
        except ImportError:
            with open(_candidate, encoding="utf-8") as _f:
                for _line in _f:
                    _line = _line.strip()
                    if _line and not _line.startswith("#") and "=" in _line:
                        _k, _, _v = _line.partition("=")
                        if _k.strip() and _k.strip() not in os.environ:
                            os.environ[_k.strip()] = _v.strip().strip('"').strip("'")
        break

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from routers.documents import router as documents_router
from routers.health import router as health_router
from routers.knowledge_graph import router as knowledge_graph_router
from routers.memory import router as memory_router
from routers.models import router as models_router
from routers.orchestration import router as orchestration_router
from routers.search import router as search_router

# ── Structured Logger ─────────────────────────────────────────────────────────
_logger = logging.getLogger("nexus.api")
if not _logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    _logger.addHandler(_handler)
_logger.setLevel(logging.INFO)
_logger.propagate = False


def _log_request(level: str, event: str, **fields: Any) -> None:
    line = json.dumps(
        {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": level.upper(),
            "service": "nexus-api",
            "event": event,
            **fields,
        },
        default=str,
    )
    if level == "error":
        _logger.error(line)
    else:
        _logger.info(line)


WEB_API_URL = (os.getenv("WEB_API_URL") or os.getenv("NEXT_PUBLIC_APP_URL") or "http://127.0.0.1:3000").rstrip("/")


async def verify_caller_auth(request: Request) -> dict[str, Any]:
    """Verify Bearer JWT, DB-backed API token (via Web auth introspection), or gateway-authenticated headers."""
    auth_header = request.headers.get("authorization", "")
    bearer = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
    jwt_secret = os.getenv("JWT_SECRET", "")

    if bearer:
        if not bearer.startswith(("nx_live_", "nx_test_", "nx_")) and jwt_secret:
            try:
                decoded = jwt.decode(bearer, jwt_secret, algorithms=["HS256"])
                if decoded.get("tokenType") == "2fa_challenge":
                    raise HTTPException(status_code=401, detail="2FA challenge token is invalid for API calls.")
                request.state.user_id = decoded.get("sub")
                return {
                    "sub": str(decoded.get("sub", "")),
                    "role": str(decoded.get("role", "MEMBER")).upper(),
                    "orgId": str(decoded.get("orgId", "")),
                    "token": bearer,
                }
            except jwt.PyJWTError as exc:
                raise HTTPException(status_code=401, detail="Invalid or expired Bearer token.") from exc

        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                res = await client.get(
                    f"{WEB_API_URL}/api/auth/me",
                    headers={
                        "Authorization": f"Bearer {bearer}",
                        "X-Request-Id": getattr(request.state, "request_id", ""),
                    },
                )
            if res.status_code == 200:
                payload = res.json()
                user = payload.get("user") if isinstance(payload, dict) else None
                if payload.get("authenticated") and isinstance(user, dict):
                    request.state.user_id = user.get("id")
                    return {
                        "sub": str(user.get("id", "")),
                        "role": str(user.get("role", "MEMBER")).upper(),
                        "orgId": str(user.get("orgId") or user.get("organizationId") or ""),
                        "token": bearer,
                    }
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=503,
                detail="Authentication verification service unavailable.",
            ) from exc

        raise HTTPException(status_code=401, detail="Invalid or expired Bearer token.")

    raise HTTPException(status_code=401, detail="Authentication required.")


app = FastAPI(
    title="NEXUS AI API",
    version="0.2.0",
    description="Core platform API for health, orchestration, models, memory, RAG, and knowledge graph.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv(
            "CORS_ALLOWED_ORIGINS",
            "http://localhost:3000,http://localhost:3001,http://localhost:8080,http://127.0.0.1:3000",
        ).split(",")
        if origin.strip()
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Process-Time-Ms"],
)


@app.middleware("http")
async def add_request_id_and_logs(request: Request, call_next) -> Response:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    started = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    response.headers["X-Request-Id"] = request_id
    response.headers["X-Process-Time-Ms"] = str(duration_ms)
    _log_request(
        "info" if response.status_code < 500 else "error",
        "api.request",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
        duration_ms=duration_ms,
        user_id=getattr(request.state, "user_id", request.headers.get("x-user-id")),
    )
    return response


@app.exception_handler(HTTPException)
async def http_error_handler(request: Request, exc: HTTPException) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "error": exc.detail if isinstance(exc.detail, str) else "Request failed",
            "detail": None if isinstance(exc.detail, str) else exc.detail,
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    return JSONResponse(
        status_code=422,
        content={
            "success": False,
            "error": "Request validation failed",
            "detail": exc.errors(),
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(Exception)
async def global_error_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    _log_request("error", "api.unhandled_error", request_id=request_id, path=request.url.path, error=str(exc))
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "error": "Internal server error",
            "detail": str(exc),
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )


# Public health & model catalog routes
app.include_router(health_router, prefix="/v1")
app.include_router(models_router, prefix="/v1")

# Protected domain routes (require verified Bearer JWT or API token)
_auth_deps = [Depends(verify_caller_auth)]
app.include_router(orchestration_router, prefix="/v1", dependencies=_auth_deps)
app.include_router(documents_router, prefix="/v1", dependencies=_auth_deps)
app.include_router(memory_router, prefix="/v1", dependencies=_auth_deps)
app.include_router(knowledge_graph_router, prefix="/v1", dependencies=_auth_deps)
app.include_router(search_router, prefix="/v1", dependencies=_auth_deps)


@app.post("/v1/tokens")
async def proxy_create_token(
    request: Request,
    principal: dict[str, Any] = Depends(verify_caller_auth),
) -> JSONResponse:
    """Delegate token creation to canonical DB-backed Next.js /api/tokens."""
    body = await request.json()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.post(
                f"{WEB_API_URL}/api/tokens",
                headers={
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {principal['token']}",
                    "X-Request-Id": getattr(request.state, "request_id", ""),
                },
                json={
                    "name": body.get("label") or body.get("name") or "API Key",
                    "scope": body.get("scope"),
                    "scopes": body.get("scopes"),
                    "expiresInDays": body.get("expiresInDays"),
                },
            )
        return JSONResponse(status_code=res.status_code, content=res.json())
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Canonical token service ({WEB_API_URL}/api/tokens) unavailable: {exc}",
        ) from exc


@app.get("/")
def read_root() -> dict[str, str]:
    return {"service": "nexus-api", "status": "online", "version": "0.2.0"}
