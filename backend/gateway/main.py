"""
NEXUS AI API Gateway
Canonical edge router for downstream FastAPI Core API, FastAPI AI Service, and Next.js Web API.
Handles authentication & authorization propagation, request IDs, structured logging,
sliding-window rate limiting, timeouts, safe idempotent retries, and dependency health checks.
"""

import asyncio
import hashlib
import json
import logging
import os
import random
import threading
import time
import uuid
from collections import deque
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import jwt
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field


def _load_env_files() -> None:
    """Load monorepo .env files without overriding already exported environment variables."""
    root = Path(__file__).resolve().parents[2]
    for candidate in [
        Path(__file__).resolve().parent / ".env",
        root / ".env",
        root / ".env.local",
        root / "apps" / "web" / ".env.local",
    ]:
        if not candidate.exists():
            continue
        try:
            from dotenv import load_dotenv

            load_dotenv(candidate, override=False)
        except ImportError:
            with open(candidate, encoding="utf-8") as handle:
                for line in handle:
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#") or "=" not in stripped:
                        continue
                    key, _, val = stripped.partition("=")
                    k = key.strip()
                    v = val.strip().strip('"').strip("'")
                    if k and k not in os.environ:
                        os.environ[k] = v


_load_env_files()

# ── Structured JSON Logger ────────────────────────────────────────────────────
_logger = logging.getLogger("nexus.gateway")
if not _logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(message)s"))
    _logger.addHandler(_handler)
_logger.setLevel(logging.INFO)
_logger.propagate = False


def log_event(level: str, event: str, **fields: Any) -> None:
    payload = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "level": level.upper(),
        "service": "nexus-gateway",
        "event": event,
        **fields,
    }
    line = json.dumps(payload, default=str)
    if level.lower() == "error":
        _logger.error(line)
    elif level.lower() == "warning":
        _logger.warning(line)
    else:
        _logger.info(line)


# ── Runtime Configuration ─────────────────────────────────────────────────────
class GatewaySettings(BaseModel):
    environment: str = Field(default_factory=lambda: os.getenv("NODE_ENV", "development"))
    core_api_url: str = Field(
        default_factory=lambda: (
            os.getenv("CORE_API_URL")
            or os.getenv("API_BASE_URL")
            or "http://127.0.0.1:8000"
        ).rstrip("/")
    )
    ai_service_url: str = Field(
        default_factory=lambda: (os.getenv("AI_SERVICE_URL") or "http://127.0.0.1:8001").rstrip("/")
    )
    web_api_url: str = Field(
        default_factory=lambda: (
            os.getenv("WEB_API_URL")
            or os.getenv("NEXT_PUBLIC_APP_URL")
            or "http://127.0.0.1:3000"
        ).rstrip("/")
    )
    jwt_secret: str = Field(default_factory=lambda: os.getenv("JWT_SECRET", ""))
    connect_timeout_s: float = Field(
        default_factory=lambda: float(os.getenv("GATEWAY_CONNECT_TIMEOUT_S", "3.0"))
    )
    default_timeout_s: float = Field(
        default_factory=lambda: float(os.getenv("GATEWAY_TIMEOUT_S", "30.0"))
    )
    ai_timeout_s: float = Field(
        default_factory=lambda: float(os.getenv("GATEWAY_AI_TIMEOUT_S", "90.0"))
    )
    max_get_retries: int = Field(
        default_factory=lambda: int(os.getenv("GATEWAY_GET_RETRIES", "2"))
    )
    retry_backoff_s: float = Field(
        default_factory=lambda: float(os.getenv("GATEWAY_RETRY_BACKOFF_S", "0.2"))
    )
    rate_limit_requests: int = Field(
        default_factory=lambda: int(os.getenv("GATEWAY_RATE_LIMIT_REQUESTS", "120"))
    )
    rate_limit_window_s: int = Field(
        default_factory=lambda: int(os.getenv("GATEWAY_RATE_LIMIT_WINDOW_S", "60"))
    )
    allowed_origins: list[str] = Field(
        default_factory=lambda: [
            origin.strip()
            for origin in os.getenv(
                "GATEWAY_ALLOWED_ORIGINS",
                "http://localhost:3000,http://localhost:3001,http://127.0.0.1:3000",
            ).split(",")
            if origin.strip()
        ]
    )


settings = GatewaySettings()

# ── Shared State: HTTP Client, Rate Limiter & Token Introspection Cache ───────
_http_client: httpx.AsyncClient | None = None
_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = {}
_token_cache_lock = threading.Lock()
_token_cache: dict[str, tuple[float, dict[str, Any]]] = {}

IDEMPOTENT_METHODS = {"GET", "HEAD", "OPTIONS"}
TRANSIENT_STATUS_CODES = {502, 503, 504}
SKIP_RESPONSE_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "content-length",
    "content-encoding",
}


def get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=httpx.Timeout(
                connect=settings.connect_timeout_s,
                read=settings.ai_timeout_s,
                write=settings.default_timeout_s,
                pool=5.0,
            ),
            follow_redirects=False,
        )
    return _http_client


@asynccontextmanager
async def lifespan(_app: FastAPI):
    get_http_client()
    log_event(
        "info",
        "gateway.starting",
        environment=settings.environment,
        core_api_url=settings.core_api_url,
        ai_service_url=settings.ai_service_url,
        web_api_url=settings.web_api_url,
    )
    yield
    global _http_client
    if _http_client is not None and not _http_client.is_closed:
        await _http_client.aclose()
    log_event("info", "gateway.stopped")


# ── Pydantic Request & Response Models ────────────────────────────────────────
class AgentRunPayload(BaseModel):
    agent_type: str = Field(min_length=1, max_length=64)
    task: str = Field(min_length=3, max_length=25000)
    context: str = Field(default="", max_length=25000)
    documents: list[str] = Field(default_factory=list, max_length=25)
    data: dict[str, Any] = Field(default_factory=dict)
    model: str = Field(default="auto", min_length=1, max_length=100)
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    strategy: str = Field(default="chain_of_thought", max_length=64)
    top_k: int = Field(default=5, ge=1, le=50)
    max_steps: int = Field(default=8, ge=1, le=25)
    timeout_seconds: float | None = Field(default=None, ge=0.5, le=300.0)
    max_retries: int | None = Field(default=None, ge=0, le=5)


class OrchestrationPayload(BaseModel):
    problem: str = Field(min_length=10, max_length=4000)
    context: str | None = Field(default=None, max_length=4000)
    clarifications: dict[str, str] | None = None
    documents: list[str] | None = None
    model: str | None = Field(default=None, max_length=100)
    execution_mode: str | None = Field(default=None, max_length=24)
    max_retries: int | None = Field(default=None, ge=0, le=3)
    max_qc_revisions: int | None = Field(default=None, ge=0, le=2)
    node_timeout_seconds: float | None = Field(default=None, ge=0.5, le=180.0)
    request_id: str | None = Field(default=None, max_length=128)


class GatewayPrincipal(BaseModel):
    sub: str
    email: str = ""
    name: str = ""
    role: str = "MEMBER"
    org_id: str = ""
    auth_type: str = "jwt"
    scopes: list[str] = Field(default_factory=list)
    raw_token: str = ""


def _error_payload(
    request_id: str,
    error: str,
    code: str,
    detail: str | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "success": False,
        "error": error,
        "code": code,
        "request_id": request_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if detail:
        body["detail"] = detail
    return body


def _success_payload(
    request_id: str,
    data: Any,
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "success": True,
        "data": data,
        "request_id": request_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    if meta:
        body["meta"] = meta
    return body


# ── App & Middleware ──────────────────────────────────────────────────────────
app = FastAPI(
    title="NEXUS AI API Gateway",
    version="1.0.0",
    description=(
        "Canonical API gateway routing traffic across NEXUS Web/Auth (3000), "
        "Core API (8000), and AI Service (8001) with auth propagation, rate limiting, "
        "timeouts, safe retries, and unified health telemetry."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o for o in settings.allowed_origins if o != "*"] or ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Process-Time-Ms", "X-RateLimit-Remaining"],
)

_gateway_redis_client = None


def _get_gateway_redis():
    global _gateway_redis_client
    redis_url = os.getenv("REDIS_URL", "").strip()
    if not redis_url:
        return None
    if _gateway_redis_client is not None:
        return _gateway_redis_client
    try:
        import redis as redis_lib  # type: ignore[import-untyped]
        _gateway_redis_client = redis_lib.from_url(redis_url, socket_connect_timeout=1.5, decode_responses=True)
        return _gateway_redis_client
    except Exception:
        return None


def _check_rate_limit(key: str) -> tuple[bool, int, int]:
    r_client = _get_gateway_redis()
    if r_client is not None:
        try:
            r_key = f"nx:gw:rl:{key}"
            count = int(r_client.incr(r_key))
            ttl = int(r_client.ttl(r_key))
            if count == 1 or ttl < 0:
                r_client.expire(r_key, settings.rate_limit_window_s)
                ttl = settings.rate_limit_window_s
            allowed = count <= settings.rate_limit_requests
            remaining = max(0, settings.rate_limit_requests - count)
            return allowed, remaining, 0 if allowed else max(1, ttl)
        except Exception:
            pass

    now = time.monotonic()
    cutoff = now - settings.rate_limit_window_s
    with _rate_lock:
        bucket = _rate_buckets.setdefault(key, deque())
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= settings.rate_limit_requests:
            retry_after = max(1, int(bucket[0] + settings.rate_limit_window_s - now) + 1)
            return False, 0, retry_after
        bucket.append(now)
        remaining = max(0, settings.rate_limit_requests - len(bucket))
        return True, remaining, 0


@app.middleware("http")
async def request_context_and_rate_limit(request: Request, call_next) -> Response:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    start = time.perf_counter()

    client_ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (
        request.client.host if request.client else "unknown"
    )

    if not request.url.path.startswith("/health") and request.method != "OPTIONS":
        allowed, remaining, retry_after = _check_rate_limit(f"gw:{client_ip}")
        if not allowed:
            log_event(
                "warning",
                "gateway.rate_limited",
                request_id=request_id,
                method=request.method,
                path=request.url.path,
                client_ip=client_ip,
                retry_after=retry_after,
            )
            return JSONResponse(
                status_code=429,
                content=_error_payload(
                    request_id,
                    f"Rate limit exceeded. Retry in {retry_after} seconds.",
                    "RATE_LIMITED",
                ),
                headers={"Retry-After": str(retry_after), "X-Request-Id": request_id},
            )
    else:
        remaining = settings.rate_limit_requests

    response = await call_next(request)
    duration_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-Id"] = request_id
    response.headers["X-Process-Time-Ms"] = str(duration_ms)
    response.headers["X-RateLimit-Remaining"] = str(remaining)

    log_event(
        "info" if response.status_code < 500 else "error",
        "gateway.request",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
        duration_ms=duration_ms,
        client_ip=client_ip,
        user_id=getattr(request.state, "user_id", None),
        upstream=getattr(request.state, "upstream", None),
    )
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    detail = exc.detail if isinstance(exc.detail, str) else json.dumps(exc.detail)
    code_map = {
        400: "BAD_REQUEST",
        401: "UNAUTHORIZED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        429: "RATE_LIMITED",
        502: "BAD_GATEWAY",
        503: "SERVICE_UNAVAILABLE",
        504: "GATEWAY_TIMEOUT",
    }
    return JSONResponse(
        status_code=exc.status_code,
        content=_error_payload(request_id, detail, code_map.get(exc.status_code, "HTTP_ERROR")),
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    first_err = exc.errors()[0] if exc.errors() else {"msg": "Validation error"}
    loc = ".".join(str(p) for p in first_err.get("loc", []))
    msg = f"{loc}: {first_err.get('msg', 'Invalid request')}" if loc else str(first_err.get("msg"))
    return JSONResponse(
        status_code=422,
        content=_error_payload(request_id, msg, "VALIDATION_ERROR", detail=json.dumps(exc.errors(), default=str)),
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    log_event(
        "error",
        "gateway.unhandled_exception",
        request_id=request_id,
        path=request.url.path,
        error=str(exc),
    )
    return JSONResponse(
        status_code=500,
        content=_error_payload(request_id, "Internal gateway error", "INTERNAL_ERROR"),
        headers={"X-Request-Id": request_id},
    )


# ── Authentication & Authorization Helpers ────────────────────────────────────
async def _introspect_token_via_web(raw_token: str, request_id: str) -> GatewayPrincipal | None:
    cache_key = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    now = time.monotonic()
    with _token_cache_lock:
        cached = _token_cache.get(cache_key)
        if cached and cached[0] > now:
            return GatewayPrincipal(**cached[1], raw_token=raw_token)

    try:
        client = get_http_client()
        res = await client.get(
            f"{settings.web_api_url}/api/auth/me",
            headers={"Authorization": f"Bearer {raw_token}", "X-Request-Id": request_id},
            timeout=settings.connect_timeout_s,
        )
        if res.status_code != 200:
            return None
        body = res.json()
        if not body.get("authenticated") or not isinstance(body.get("user"), dict):
            return None
        user = body["user"]
        principal_data = {
            "sub": str(user.get("id", "")),
            "email": str(user.get("email", "")),
            "name": str(user.get("name", "")),
            "role": str(user.get("role", "MEMBER")).upper(),
            "org_id": str(user.get("orgId") or user.get("organizationId") or ""),
            "auth_type": "api_token" if raw_token.startswith(("nx_live_", "nx_test_", "nx_")) else "jwt",
            "scopes": list(user.get("scopes") or []),
        }
        with _token_cache_lock:
            _token_cache[cache_key] = (now + 15.0, principal_data)
        return GatewayPrincipal(**principal_data, raw_token=raw_token)
    except Exception:
        return None


def _extract_raw_token(request: Request) -> str | None:
    auth_header = request.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    cookie_token = request.cookies.get("nexus_token")
    if cookie_token:
        return cookie_token.strip()
    return None


async def authenticate_request(request: Request) -> GatewayPrincipal:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    raw_token = _extract_raw_token(request)
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    # DB-backed opaque API tokens (`nx_live_...`, etc.) must be validated against Web auth state
    if raw_token.startswith(("nx_live_", "nx_test_", "nx_")):
        principal = await _introspect_token_via_web(raw_token, request_id)
        if not principal:
            raise HTTPException(status_code=401, detail="Invalid, expired, or revoked API token.")
        request.state.user_id = principal.sub
        return principal

    secret = settings.jwt_secret or os.getenv("JWT_SECRET", "")
    if secret:
        try:
            decoded = jwt.decode(raw_token, secret, algorithms=["HS256"])
            if decoded.get("tokenType") == "2fa_challenge":
                raise HTTPException(status_code=401, detail="2FA challenge token cannot access protected APIs.")
            principal = GatewayPrincipal(
                sub=str(decoded.get("sub", "")),
                email=str(decoded.get("email", "")),
                name=str(decoded.get("name", "")),
                role=str(decoded.get("role", "MEMBER")).upper(),
                org_id=str(decoded.get("orgId", "")),
                auth_type=str(decoded.get("authType", "jwt")),
                scopes=list(decoded.get("scopes") or []),
                raw_token=raw_token,
            )
            if not principal.sub:
                raise HTTPException(status_code=401, detail="Token missing subject claim.")
            request.state.user_id = principal.sub
            return principal
        except jwt.PyJWTError:
            raise HTTPException(status_code=401, detail="Invalid or expired access token.")

    # Fallback to Web introspection only if gateway doesn't share JWT_SECRET locally
    principal = await _introspect_token_via_web(raw_token, request_id)
    if not principal:
        raise HTTPException(status_code=401, detail="Invalid or expired access token.")
    request.state.user_id = principal.sub
    return principal


def require_roles(principal: GatewayPrincipal, allowed_roles: set[str], required_scope: str | None = None) -> None:
    if principal.role not in allowed_roles:
        raise HTTPException(status_code=403, detail="Forbidden: insufficient role permissions.")
    if required_scope and principal.auth_type == "api_token":
        if "*" not in principal.scopes and required_scope not in principal.scopes:
            raise HTTPException(status_code=403, detail=f"Forbidden: missing scope '{required_scope}'.")


# ── Upstream Forwarding with Timeouts & Safe Retries ──────────────────────────
def _downstream_headers(
    request: Request,
    principal: GatewayPrincipal | None = None,
    include_content_type: bool = True,
) -> dict[str, str]:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    headers: dict[str, str] = {
        "X-Request-Id": request_id,
        "X-Gateway-Forwarded": "true",
        "Accept": request.headers.get("accept", "application/json"),
    }
    if include_content_type and "content-type" in request.headers:
        headers["Content-Type"] = request.headers["content-type"]
    elif include_content_type:
        headers["Content-Type"] = "application/json"

    if principal:
        headers["X-User-Id"] = principal.sub
        headers["X-Org-Id"] = principal.org_id
        headers["X-User-Role"] = principal.role
        headers["X-Auth-Type"] = principal.auth_type
        if principal.scopes:
            headers["X-Token-Scopes"] = ",".join(principal.scopes)
        if principal.raw_token:
            headers["Authorization"] = f"Bearer {principal.raw_token}"
    elif "authorization" in request.headers:
        headers["Authorization"] = request.headers["authorization"]

    if "cookie" in request.headers:
        headers["Cookie"] = request.headers["cookie"]
    return headers


async def _forward_with_retry(
    *,
    service_name: str,
    target_url: str,
    request: Request,
    principal: GatewayPrincipal | None = None,
    json_body: Any | None = None,
    raw_body: bytes | None = None,
    timeout_s: float | None = None,
) -> httpx.Response:
    request.state.upstream = service_name
    method = request.method.upper()
    can_retry = method in IDEMPOTENT_METHODS
    attempts = (settings.max_get_retries + 1) if can_retry else 1
    client = get_http_client()
    request_id = getattr(request.state, "request_id", "")
    headers = _downstream_headers(request, principal)
    query_str = request.url.query
    full_url = f"{target_url}?{query_str}" if query_str else target_url
    effective_timeout = timeout_s or settings.default_timeout_s

    last_exc: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            resp = await client.request(
                method=method,
                url=full_url,
                headers=headers,
                json=json_body if json_body is not None else None,
                content=raw_body if json_body is None else None,
                timeout=httpx.Timeout(
                    connect=settings.connect_timeout_s,
                    read=effective_timeout,
                    write=effective_timeout,
                    pool=5.0,
                ),
            )
            if can_retry and resp.status_code in TRANSIENT_STATUS_CODES and attempt < attempts:
                delay = settings.retry_backoff_s * (2 ** (attempt - 1)) + random.uniform(0, 0.05)
                log_event(
                    "warning",
                    "gateway.upstream_retry",
                    request_id=request_id,
                    upstream=service_name,
                    attempt=attempt,
                    status_code=resp.status_code,
                    backoff_s=round(delay, 3),
                )
                await asyncio.sleep(delay)
                continue
            return resp
        except httpx.TimeoutException as exc:
            last_exc = exc
            if can_retry and attempt < attempts:
                await asyncio.sleep(settings.retry_backoff_s * (2 ** (attempt - 1)))
                continue
            raise HTTPException(
                status_code=504,
                detail=f"{service_name} request timed out after {effective_timeout}s.",
            ) from exc
        except httpx.ConnectError as exc:
            last_exc = exc
            if can_retry and attempt < attempts:
                await asyncio.sleep(settings.retry_backoff_s * (2 ** (attempt - 1)))
                continue
            raise HTTPException(
                status_code=503,
                detail=f"{service_name} is currently unavailable ({target_url}).",
            ) from exc
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=502,
                detail=f"{service_name} upstream transport error: {exc}",
            ) from exc

    raise HTTPException(status_code=503, detail=f"{service_name} unavailable: {last_exc}")


async def _proxy_response(upstream: httpx.Response, request_id: str) -> Response:
    content_type = upstream.headers.get("content-type", "")
    if "text/event-stream" in content_type:
        return StreamingResponse(
            upstream.aiter_bytes(),
            status_code=upstream.status_code,
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "X-Accel-Buffering": "no",
                "X-Request-Id": request_id,
            },
        )

    out_headers = {
        k: v
        for k, v in upstream.headers.items()
        if k.lower() not in SKIP_RESPONSE_HEADERS
    }
    out_headers["X-Request-Id"] = request_id
    return Response(
        content=upstream.content,
        status_code=upstream.status_code,
        headers=out_headers,
        media_type=content_type.split(";")[0] if content_type else None,
    )


async def _probe_service(name: str, url: str) -> dict[str, Any]:
    started = time.perf_counter()
    client = get_http_client()
    try:
        res = await client.get(url, timeout=settings.connect_timeout_s)
        latency_ms = round((time.perf_counter() - started) * 1000, 1)
        body = res.json() if "application/json" in res.headers.get("content-type", "") else {}
        return {
            "service": name,
            "url": url,
            "status": "ready" if res.status_code < 400 else "degraded",
            "http_status": res.status_code,
            "latency_ms": latency_ms,
            "details": body,
        }
    except Exception as exc:
        latency_ms = round((time.perf_counter() - started) * 1000, 1)
        return {
            "service": name,
            "url": url,
            "status": "offline",
            "latency_ms": latency_ms,
            "error": str(exc),
        }


# ── Health & Routing Discovery Endpoints ──────────────────────────────────────
@app.get("/", include_in_schema=False)
async def root(request: Request) -> dict[str, Any]:
    return _success_payload(
        getattr(request.state, "request_id", ""),
        {
            "service": "nexus-gateway",
            "version": "1.0.0",
            "status": "online",
            "routes": {
                "agents": "/api/v1/agents",
                "ai": "/api/v1/ai/*",
                "orchestration": "/api/v1/orchestration/{plan|execute|report}",
                "models": "/api/v1/models",
                "auth": "/api/v1/auth/*",
                "tokens": "/api/v1/tokens",
                "health": "/health",
            },
        },
    )


@app.get("/health", tags=["Health"])
async def health_check(request: Request, probe: str | None = None) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    if probe == "live":
        return {
            "success": True,
            "service": "nexus-gateway",
            "status": "alive",
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    core_probe, ai_probe, web_probe = await asyncio.gather(
        _probe_service("core-api", f"{settings.core_api_url}/v1/health"),
        _probe_service("ai-service", f"{settings.ai_service_url}/health"),
        _probe_service("web-api", f"{settings.web_api_url}/api/health?probe=live"),
    )

    services = {
        "core_api": core_probe,
        "ai_service": ai_probe,
        "web_api": web_probe,
    }
    ready_count = sum(1 for item in services.values() if item["status"] == "ready")
    overall = "healthy" if ready_count == len(services) else ("degraded" if ready_count > 0 else "unhealthy")

    return {
        "success": overall != "unhealthy",
        "service": "nexus-gateway",
        "status": overall,
        "request_id": request_id,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "services": services,
    }


@app.get("/health/ready", tags=["Health"])
async def readiness_check(request: Request) -> JSONResponse:
    health = await health_check(request)
    status_code = 200 if health["services"]["ai_service"]["status"] == "ready" or health["services"]["core_api"]["status"] == "ready" else 503
    return JSONResponse(status_code=status_code, content=health)


@app.get("/api/v1/system/status", tags=["System"])
async def system_status(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    health = await health_check(request)
    return _success_payload(
        getattr(request.state, "request_id", ""),
        {
            "environment": settings.environment,
            "user": {"id": principal.sub, "role": principal.role, "org_id": principal.org_id},
            "status": health["status"],
            "services": health["services"],
        },
    )


# ── Canonical Agent Endpoints (Connected to Real AI Service) ──────────────────
@app.get("/api/v1/agents", tags=["Agents"])
async def list_agents(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/list",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))

    payload = upstream.json()
    agents = payload.get("agents", [])
    return _success_payload(
        request_id,
        agents,
        meta={
            "count": payload.get("total", len(agents)),
            "active_provider": payload.get("active_provider"),
            "active_model": payload.get("active_model"),
            "upstream": "ai-service",
        },
    )


@app.post("/api/v1/agents/run", tags=["Agents"])
async def run_agent(
    payload: AgentRunPayload,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    require_roles(principal, {"ADMIN", "MEMBER", "SYSTEM"}, required_scope="agents:execute")

    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/run",
        request=request,
        principal=principal,
        json_body=payload.model_dump(exclude_none=True),
        timeout_s=settings.ai_timeout_s,
    )
    if upstream.status_code >= 400:
        err_body = upstream.json() if "application/json" in upstream.headers.get("content-type", "") else {}
        detail = err_body.get("detail") or err_body.get("error") or upstream.text
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))

    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.get("/api/v1/agents/registry", tags=["Agents"])
async def agent_registry(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/registry",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.get("/api/v1/agents/executions", tags=["Agents"])
async def agent_executions(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    qs = f"?{request.url.query}" if request.url.query else ""
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/executions{qs}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.get("/api/v1/agents/metrics", tags=["Agents"])
async def agent_metrics_endpoint(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    qs = f"?{request.url.query}" if request.url.query else ""
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/metrics{qs}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.get("/api/v1/agents/logs", tags=["Agents"])
async def agent_logs_endpoint(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    qs = f"?{request.url.query}" if request.url.query else ""
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/logs{qs}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.get("/api/v1/agents/{agent_type}", tags=["Agents"])
async def get_agent_detail_gateway(
    agent_type: str,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/{agent_type}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


@app.patch("/api/v1/agents/{agent_type}", tags=["Agents"])
async def patch_agent_config_gateway(
    agent_type: str,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    require_roles(principal, {"ADMIN", "MEMBER", "SYSTEM"})
    body = await request.json()
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/agents/{agent_type}",
        request=request,
        principal=principal,
        json_body=body,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "ai-service"})


# ── AI Service Proxy (/api/v1/ai/* → ai-service/api/v1/*) ─────────────────────
@app.api_route("/api/v1/ai/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], tags=["AI Service"])
async def proxy_ai_service(
    path: str,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> Response:
    request_id = getattr(request.state, "request_id", "")
    clean_path = path.lstrip("/")
    if clean_path.startswith("nexus-agent/export-training-data") or clean_path.startswith("nexus-agent/test"):
        require_roles(principal, {"ADMIN", "SYSTEM"}, required_scope="training:export")

    raw_body = await request.body() if request.method not in IDEMPOTENT_METHODS else None
    upstream = await _forward_with_retry(
        service_name="ai-service",
        target_url=f"{settings.ai_service_url}/api/v1/{clean_path}",
        request=request,
        principal=principal,
        raw_body=raw_body,
        timeout_s=settings.ai_timeout_s,
    )
    return await _proxy_response(upstream, request_id)


# ── Orchestration Proxy (/api/v1/orchestration/* → core-api/v1/orchestration/*)
@app.post("/api/v1/orchestration/{action}", tags=["Orchestration"])
async def proxy_orchestration(
    action: str,
    payload: OrchestrationPayload,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    if action not in {"plan", "execute", "report"}:
        raise HTTPException(status_code=400, detail=f"Unsupported orchestration action: {action}")
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="core-api",
        target_url=f"{settings.core_api_url}/v1/orchestration/{action}",
        request=request,
        principal=principal,
        json_body={**payload.model_dump(exclude_none=True), "request_id": payload.request_id or request_id},
        timeout_s=settings.ai_timeout_s,
    )
    if upstream.status_code >= 400:
        err_body = upstream.json() if "application/json" in upstream.headers.get("content-type", "") else {}
        detail = err_body.get("detail") or err_body.get("error") or upstream.text
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "core-api"})


@app.get("/api/v1/orchestration/executions", tags=["Orchestration"])
async def list_orchestration_executions(
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    qs = f"?{request.url.query}" if request.url.query else ""
    upstream = await _forward_with_retry(
        service_name="core-api",
        target_url=f"{settings.core_api_url}/v1/orchestration/executions{qs}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "core-api"})


@app.get("/api/v1/orchestration/executions/{execution_id}", tags=["Orchestration"])
async def get_orchestration_execution(
    execution_id: str,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="core-api",
        target_url=f"{settings.core_api_url}/v1/orchestration/executions/{execution_id}",
        request=request,
        principal=principal,
        timeout_s=settings.default_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "core-api"})


@app.post("/api/v1/orchestration/executions/{execution_id}/{op}", tags=["Orchestration"])
async def control_orchestration_execution(
    execution_id: str,
    op: str,
    request: Request,
    principal: GatewayPrincipal = Depends(authenticate_request),
) -> dict[str, Any]:
    if op not in {"cancel", "retry"}:
        raise HTTPException(status_code=400, detail=f"Unsupported orchestration control action: {op}")
    require_roles(principal, {"ADMIN", "MEMBER", "SYSTEM"})
    request_id = getattr(request.state, "request_id", "")
    upstream = await _forward_with_retry(
        service_name="core-api",
        target_url=f"{settings.core_api_url}/v1/orchestration/executions/{execution_id}/{op}",
        request=request,
        principal=principal,
        json_body={},
        timeout_s=settings.ai_timeout_s,
    )
    if upstream.status_code >= 400:
        detail = upstream.json().get("detail", upstream.text) if upstream.content else upstream.reason_phrase
        raise HTTPException(status_code=upstream.status_code, detail=str(detail))
    return _success_payload(request_id, upstream.json(), meta={"upstream": "core-api"})


# ── Core API Proxy Routes (/v1/* and /api/v1/{models,memory,knowledge,documents,rag})
@app.api_route("/api/v1/{service_prefix:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def proxy_domain_routes(service_prefix: str, request: Request) -> Response:
    request_id = getattr(request.state, "request_id", "")
    clean = service_prefix.lstrip("/")
    raw_body = await request.body() if request.method not in IDEMPOTENT_METHODS else None

    # Public auth routes forwarded to Next.js canonical auth service
    if clean.startswith("auth/"):
        principal = None
        if clean in {"auth/me", "auth/logout"}:
            principal = await authenticate_request(request)
        upstream = await _forward_with_retry(
            service_name="web-api",
            target_url=f"{settings.web_api_url}/api/{clean}",
            request=request,
            principal=principal,
            raw_body=raw_body,
            timeout_s=settings.default_timeout_s,
        )
        return await _proxy_response(upstream, request_id)

    principal = await authenticate_request(request)

    # Canonical Web API routes (tokens, workflows, org invitations)
    if clean == "tokens" or clean.startswith(("tokens/", "workflows", "org/")):
        if clean.startswith("org/"):
            require_roles(principal, {"ADMIN", "SYSTEM"})
        upstream = await _forward_with_retry(
            service_name="web-api",
            target_url=f"{settings.web_api_url}/api/{clean}",
            request=request,
            principal=principal,
            raw_body=raw_body,
            timeout_s=settings.default_timeout_s,
        )
        return await _proxy_response(upstream, request_id)

    # Core FastAPI domain routes
    core_prefixes = ("models", "memory", "knowledge", "documents", "rag", "health")
    if clean == "models" or clean.startswith(core_prefixes):
        upstream = await _forward_with_retry(
            service_name="core-api",
            target_url=f"{settings.core_api_url}/v1/{clean}",
            request=request,
            principal=principal,
            raw_body=raw_body,
            timeout_s=settings.default_timeout_s,
        )
        return await _proxy_response(upstream, request_id)

    raise HTTPException(status_code=404, detail=f"No gateway route matches /api/v1/{clean}")


@app.api_route("/v1/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], tags=["Core API Proxy"])
async def proxy_v1_passthrough(path: str, request: Request) -> Response:
    request_id = getattr(request.state, "request_id", "")
    clean = path.lstrip("/")
    is_health = clean.startswith("health")
    principal = None if is_health else await authenticate_request(request)
    raw_body = await request.body() if request.method not in IDEMPOTENT_METHODS else None

    target_service = "web-api" if clean.startswith("tokens") else "core-api"
    target_url = (
        f"{settings.web_api_url}/api/{clean}"
        if target_service == "web-api"
        else f"{settings.core_api_url}/v1/{clean}"
    )

    upstream = await _forward_with_retry(
        service_name=target_service,
        target_url=target_url,
        request=request,
        principal=principal,
        raw_body=raw_body,
        timeout_s=settings.ai_timeout_s if clean.startswith("orchestration") else settings.default_timeout_s,
    )
    return await _proxy_response(upstream, request_id)
