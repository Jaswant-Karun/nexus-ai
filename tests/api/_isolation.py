from __future__ import annotations

import importlib
import sys
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[2]
API_ROOT = str(ROOT / "backend" / "api")
AI_SERVICE_ROOT = str(ROOT / "backend" / "ai-service")
GATEWAY_ROOT = str(ROOT / "backend" / "gateway")
AGENTS_ROOT = str(ROOT / "agents")

COLLIDING_PREFIXES = (
    "main",
    "config",
    "dependencies",
    "exceptions",
    "logging_config",
    "routers",
    "schemas",
    "services",
    "providers",
    "planner",
    "prompt_builder",
    "reasoning",
    "recommendation",
    "report_generator",
    "reranking",
    "summarizer",
    "tools",
    "research-agent",
    "vector_search",
    "embeddings",
    "workflow_generator",
    "shared",
)


def activate_service_root(primary_root: str, *, extra_roots: tuple[str, ...] = ()) -> Callable[[], None]:
    """Snapshot sys.path + colliding service packages, activate primary_root, and return a restore callback."""
    saved_sys_path = list(sys.path)
    saved_modules: dict[str, Any] = {}

    for mod_name in list(sys.modules.keys()):
        if any(mod_name == p or mod_name.startswith(f"{p}.") for p in COLLIDING_PREFIXES):
            saved_modules[mod_name] = sys.modules.pop(mod_name)

    all_service_roots = {API_ROOT, AI_SERVICE_ROOT, GATEWAY_ROOT, AGENTS_ROOT}
    other_paths = [p for p in sys.path if p not in all_service_roots and p not in extra_roots]
    sys.path = [primary_root, *extra_roots, *other_paths]
    importlib.invalidate_caches()

    def restore() -> None:
        for mod_name in list(sys.modules.keys()):
            if any(mod_name == p or mod_name.startswith(f"{p}.") for p in COLLIDING_PREFIXES):
                sys.modules.pop(mod_name, None)
        sys.modules.update(saved_modules)
        sys.path = saved_sys_path
        importlib.invalidate_caches()

    return restore
