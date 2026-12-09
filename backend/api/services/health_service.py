from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from urllib import request as urllib_request

from schemas.health import HealthDependency, HealthResponse


_LOCAL_OPENER = urllib_request.build_opener(urllib_request.ProxyHandler({}))


def _check_providers() -> dict[str, bool]:
    """
    Check which AI provider API keys are actually configured.
    Reads directly from environment variables (loaded from .env / .env.local
    by the process that starts the API server).
    """
    return {
        "openai":    bool(os.getenv("OPENAI_API_KEY",    "").strip()),
        "anthropic": bool(os.getenv("ANTHROPIC_API_KEY", "").strip()),
        "google":    bool(os.getenv("GOOGLE_AI_API_KEY", "").strip()),
        "xai":       bool(os.getenv("XAI_API_KEY",       "").strip()),
        "deepseek":  bool(os.getenv("DEEPSEEK_API_KEY",  "").strip()),
    }


def _check_postgres() -> HealthDependency:
    db_url = os.getenv("DATABASE_URL") or os.getenv("POSTGRES_URL") or "postgresql://postgres:postgres@localhost:5432/nexus_ai"
    start = time.monotonic()

    try:
        import psycopg  # type: ignore[import-untyped]
        with psycopg.connect(db_url, connect_timeout=3) as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
        return HealthDependency(name="postgres", status="ready", latency_ms=int((time.monotonic() - start) * 1000))
    except ImportError:
        pass
    except Exception:
        return HealthDependency(name="postgres", status="degraded", latency_ms=0)

    try:
        import psycopg2  # type: ignore[import-untyped]
        conn = psycopg2.connect(db_url, connect_timeout=3)
        conn.close()
        return HealthDependency(name="postgres", status="ready", latency_ms=int((time.monotonic() - start) * 1000))
    except Exception:
        return HealthDependency(name="postgres", status="degraded", latency_ms=0)


def _check_dependencies() -> list[HealthDependency]:
    """
    Attempt real connectivity checks.
    Falls back to a 'degraded' status if a service is unreachable so the
    API itself never crashes on startup.
    """
    deps: list[HealthDependency] = [_check_postgres()]

    # ── Redis ─────────────────────────────────────────────────────────────────
    try:
        import redis as redis_lib  # type: ignore[import-untyped]
        redis_url = os.getenv("REDIS_URL", "redis://localhost:6379")
        start     = time.monotonic()
        r         = redis_lib.from_url(redis_url, socket_connect_timeout=2)
        r.ping()
        latency = int((time.monotonic() - start) * 1000)
        deps.append(HealthDependency(name="redis", status="ready", latency_ms=latency))
    except Exception:
        deps.append(HealthDependency(name="redis", status="degraded", latency_ms=0))

    # ── Vector store (Qdrant) ─────────────────────────────────────────────────
    try:
        qdrant_url = os.getenv("QDRANT_URL", "http://localhost:6333").rstrip("/")
        start      = time.monotonic()
        req        = urllib_request.Request(f"{qdrant_url}/readyz")
        opener     = _LOCAL_OPENER if ("localhost" in qdrant_url or "127.0.0.1" in qdrant_url) else urllib_request.build_opener()
        with opener.open(req, timeout=2) as resp:
            ok = 200 <= resp.status < 300
        latency = int((time.monotonic() - start) * 1000)
        deps.append(HealthDependency(name="vector-store", status="ready" if ok else "degraded", latency_ms=latency))
    except Exception:
        deps.append(HealthDependency(name="vector-store", status="degraded", latency_ms=0))

    # ── Local Ollama (optional) ───────────────────────────────────────────────
    try:
        ollama_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        start      = time.monotonic()
        req        = urllib_request.Request(f"{ollama_url}/api/tags")
        with _LOCAL_OPENER.open(req, timeout=2) as resp:
            ok = 200 <= resp.status < 300
        deps.append(HealthDependency(name="ollama", status="ready" if ok else "degraded", latency_ms=int((time.monotonic() - start) * 1000)))
    except Exception:
        deps.append(HealthDependency(name="ollama", status="degraded", latency_ms=0))

    return deps


def build_health_response() -> HealthResponse:
    providers    = _check_providers()
    dependencies = _check_dependencies()

    # Overall status: healthy if all deps are ready, else degraded
    all_ready = all(d.status == "ready" for d in dependencies)
    status    = "healthy" if all_ready else "degraded"

    return HealthResponse(
        service="nexus-api",
        status=status,
        version="0.1.0",
        checked_at=datetime.now(timezone.utc),
        dependencies=dependencies,
        providers=providers,
    )
