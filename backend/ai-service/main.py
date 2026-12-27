"""
NEXUS AI — AI Microservice  (v1.0.0)
=====================================
Handles: LLM agents, embeddings, RAG, planning, reasoning,
         workflow generation, explainability, simulation, and more.

Start with:
    uvicorn main:app --host 0.0.0.0 --port 8001 --reload

Docs:
    http://localhost:8001/docs
    http://localhost:8001/redoc
"""

from __future__ import annotations

import asyncio
import json
import os
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import structlog
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

# ── Config ────────────────────────────────────────────────────────────────────
from config import settings

# ── All routers ───────────────────────────────────────────────────────────────
from providers.base             import ProviderError
from routers.inference        import router as inference_router
from routers.agents           import router as agents_router
from routers.awse             import router as awse_router
from routers.embeddings       import router as embeddings_router
from routers.knowledge        import router as knowledge_router
from routers.memory           import router as memory_router
from routers.explainability   import router as explainability_router
from routers.models           import router as models_router
from routers.planner          import router as planner_router
from routers.prompt_builder   import router as prompt_builder_router
from routers.reasoning        import router as reasoning_router
from routers.recommendation   import router as recommendation_router
from routers.reranking        import router as reranking_router
from routers.report_generator import router as report_generator_router
from routers.simulation       import router as simulation_router
from routers.summarizer       import router as summarizer_router
from routers.vector_search    import router as vector_search_router
from routers.workflow_generator import router as workflow_generator_router
from routers.nexus_agent        import router as nexus_agent_router

log = structlog.get_logger()

# ── Startup / shutdown ────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("nexus_ai_service.starting",
             version=settings.app_version,
             environment=settings.environment,
             default_local_model=settings.default_local_model)
    yield
    log.info("nexus_ai_service.stopped")


# ── App ───────────────────────────────────────────────────────────────────────
app = FastAPI(
    title="NEXUS AI Service",
    version=settings.app_version,
    description=(
        "Full-stack AI microservice powering the NEXUS AI platform.\n\n"
        "**Modules:**\n"
        "- 🤖 **Agents** — specialised multi-agent orchestration (GPT-4o, Claude)\n"
        "- 🧠 **Embeddings** — OpenAI + local sentence-transformers\n"
        "- 🔍 **Vector Search** — Qdrant hybrid dense+BM25 retrieval\n"
        "- 📋 **Planner** — GPT-4o task decomposition and DAG planning\n"
        "- 💬 **Reasoning** — CoT, ReAct, Tree-of-Thought, Self-Consistency\n"
        "- ✍️ **Summarizer** — stuff, map-reduce, refine strategies\n"
        "- 🔬 **Explainability** — LIME-style feature importance + attention\n"
        "- 📊 **Report Generator** — structured business intelligence reports\n"
        "- 🎯 **Reranking** — Cohere + cross-encoder for RAG precision\n"
        "- 🔄 **Recommendation** — semantic embedding-based recommendations\n"
        "- ⚙️ **Workflow Generator** — auto-generate multi-agent DAGs\n"
        "- 🎮 **Simulation** — agent behaviour simulation + what-if analysis\n"
        "- 🛠️ **Prompt Builder** — Jinja2 template engine + LLM optimisation\n"
    ),
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# ── CORS ──────────────────────────────────────────────────────────────────────
def _resolve_cors_origins() -> list[str]:
    raw = os.getenv(
        "CORS_ALLOWED_ORIGINS",
        os.getenv(
            "GATEWAY_ALLOWED_ORIGINS",
            "http://localhost:3000,http://localhost:3001,http://localhost:8000,http://localhost:8080,http://127.0.0.1:3000",
        ),
    )
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip() and o.strip() != "*"]
    app_url = os.getenv("NEXT_PUBLIC_APP_URL", "").strip().rstrip("/")
    if app_url and app_url != "*" and app_url not in origins:
        origins.append(app_url)
    return origins or ["http://localhost:3000"]


app.add_middleware(
    CORSMiddleware,
    allow_origins=_resolve_cors_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-Id", "X-Process-Time-Ms"],
)

# ── Request ID + timing middleware ───────────────────────────────────────────
@app.middleware("http")
async def add_process_time(request: Request, call_next) -> Response:
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    start = time.perf_counter()
    response = await call_next(request)
    elapsed = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-Id"] = request_id
    response.headers["X-Process-Time-Ms"] = str(elapsed)
    log.info(
        "ai_service.request",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
        duration_ms=elapsed,
        user_id=request.headers.get("x-user-id"),
        org_id=request.headers.get("x-org-id"),
    )
    return response

# ── Exception handlers ────────────────────────────────────────────────────────
@app.exception_handler(ProviderError)
async def provider_error_handler(request: Request, exc: ProviderError) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "error": exc.message,
            "code": "PROVIDER_ERROR",
            "reason": exc.reason,
            "provider": exc.provider,
            "model": exc.model,
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "error": exc.detail if isinstance(exc.detail, str) else "AI service error",
            "detail": exc.detail,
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
            "error": "Invalid AI service request payload",
            "detail": json.loads(json.dumps(exc.errors(), default=str)),
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )


@app.exception_handler(Exception)
async def global_error_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    log.error("unhandled_error", request_id=request_id, path=request.url.path, error=str(exc))
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "error": "Internal AI service error",
            "detail": str(exc),
            "request_id": request_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        },
        headers={"X-Request-Id": request_id},
    )

# ── Register all routers ──────────────────────────────────────────────────────
API = "/api/v1"

app.include_router(inference_router,          prefix=API)
app.include_router(agents_router,             prefix=API)
app.include_router(awse_router,               prefix=API)
app.include_router(knowledge_router,          prefix=API)
app.include_router(memory_router,             prefix=API)
app.include_router(models_router,             prefix=API)
app.include_router(embeddings_router,         prefix=API)
app.include_router(explainability_router,     prefix=API)
app.include_router(planner_router,            prefix=API)
app.include_router(prompt_builder_router,     prefix=API)
app.include_router(reasoning_router,          prefix=API)
app.include_router(recommendation_router,     prefix=API)
app.include_router(reranking_router,          prefix=API)
app.include_router(report_generator_router,   prefix=API)
app.include_router(simulation_router,         prefix=API)
app.include_router(summarizer_router,         prefix=API)
app.include_router(vector_search_router,      prefix=API)
app.include_router(workflow_generator_router, prefix=API)
app.include_router(nexus_agent_router,       prefix=API)

# ── Core endpoints ────────────────────────────────────────────────────────────
@app.get("/", include_in_schema=False)
async def root() -> dict:
    return {
        "service":     settings.app_name,
        "version":     settings.app_version,
        "status":      "online",
        "environment": settings.environment,
        "docs":        "/docs",
    }


@app.get("/health", tags=["Health"])
async def health() -> dict:
    """Service health check — verifies Qdrant, Redis, and NEXUS Local Model Engine status."""
    import urllib.request

    local_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def _probe(url: str, headers: dict[str, str] | None = None) -> str:
        try:
            req = urllib.request.Request(url, headers=headers or {})
            opener = local_opener if ("localhost" in url or "127.0.0.1" in url) else urllib.request.build_opener()
            with opener.open(req, timeout=2) as resp:
                return "ready" if 200 <= resp.status < 300 else "degraded"
        except Exception:
            return "degraded"

    def _ping_redis() -> str:
        if not settings.redis_url:
            return "unconfigured"
        try:
            import redis as redis_lib  # type: ignore[import-untyped]
            r = redis_lib.from_url(settings.redis_url, socket_connect_timeout=2)
            return "ready" if r.ping() else "degraded"
        except Exception:
            return "degraded"

    qdrant_headers = {"api-key": settings.qdrant_api_key} if settings.qdrant_api_key else None
    qdrant_status, redis_status = await asyncio.gather(
        asyncio.to_thread(_probe, f"{settings.qdrant_url.rstrip('/')}/readyz", qdrant_headers),
        asyncio.to_thread(_ping_redis),
    )

    from providers.client import get_provider_health
    local_health = get_provider_health(check_live=False)
    local_ready = any(h.available for h in local_health)

    checks = {
        "nexus-local": local_ready,
        "local_engine_status": "ready" if local_ready else "LOCAL_MODEL_NOT_AVAILABLE",
        "models_dir": settings.local_models_dir,
        "qdrant_url": settings.qdrant_url,
    }
    service_status = "healthy" if (local_ready and qdrant_status == "ready") else "degraded"
    return {
        "status":    service_status,
        "service":   settings.app_name,
        "version":   settings.app_version,
        "environment": settings.environment,
        "providers": checks,
        "dependencies": {
            "qdrant": qdrant_status,
            "redis": redis_status,
            "local_engine": "ready" if local_ready else "LOCAL_MODEL_NOT_AVAILABLE",
        },
        "modules": [
            "agents", "embeddings", "vector_search", "planner",
            "reasoning", "summarizer", "explainability",
            "report_generator", "reranking", "recommendation",
            "workflow_generator", "simulation", "prompt_builder",
            "nexus_agent",
        ],
    }


@app.get("/api/v1/modules", tags=["Health"],
         summary="List all API modules with their endpoint prefixes")
async def list_modules() -> dict:
    return {
        "modules": [
            {"name": "Inference",          "prefix": f"{API}/inference",          "endpoints": 2},
            {"name": "Agents",             "prefix": f"{API}/agents",             "endpoints": 3},
            {"name": "Embeddings",         "prefix": f"{API}/embeddings",         "endpoints": 3},
            {"name": "Vector Search",      "prefix": f"{API}/vector-search",      "endpoints": 4},
            {"name": "Planner",            "prefix": f"{API}/planner",            "endpoints": 1},
            {"name": "Reasoning",          "prefix": f"{API}/reasoning",          "endpoints": 2},
            {"name": "Summarizer",         "prefix": f"{API}/summarizer",         "endpoints": 2},
            {"name": "Explainability",     "prefix": f"{API}/explainability",     "endpoints": 2},
            {"name": "Report Generator",   "prefix": f"{API}/report-generator",   "endpoints": 2},
            {"name": "Reranking",          "prefix": f"{API}/reranking",          "endpoints": 2},
            {"name": "Recommendation",     "prefix": f"{API}/recommendation",     "endpoints": 1},
            {"name": "Workflow Generator", "prefix": f"{API}/workflow-generator", "endpoints": 2},
            {"name": "NEXUS Agent",        "prefix": f"{API}/nexus-agent",        "endpoints": 5},
            {"name": "Simulation",         "prefix": f"{API}/simulation",         "endpoints": 2},
            {"name": "Prompt Builder",     "prefix": f"{API}/prompt-builder",     "endpoints": 3},
        ]
    }
