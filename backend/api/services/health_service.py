from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from urllib import request as urllib_request

from schemas.health import HealthDependency, HealthResponse


_LOCAL_OPENER = urllib_request.build_opener(urllib_request.ProxyHandler({}))


def _check_providers() -> dict[str, bool]:
    """
    Check local AI engine readiness via AI_SERVICE_URL (no external API keys).
    """
    ai_url = os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8001").rstrip("/")
    local_ready = False
    try:
        import json
        req = urllib_request.Request(f"{ai_url}/api/v1/models/health?live=false")
        opener = _LOCAL_OPENER if ("localhost" in ai_url or "127.0.0.1" in ai_url or "ai-service" in ai_url) else urllib_request.build_opener()
        with opener.open(req, timeout=2) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            local_ready = any(bool(p.get("available")) for p in data.get("providers", []))
    except Exception:
        local_ready = False
    return {
        "nexus-local": local_ready,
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
