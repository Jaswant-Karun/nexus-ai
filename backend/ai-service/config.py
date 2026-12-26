"""
NEXUS AI Service — Centralised configuration.
Self-contained local intelligence configuration (no external AI API keys).
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings

_ROOT_ENV = str(Path(__file__).resolve().parents[2] / ".env")
_DEFAULT_MODELS_DIR = str(Path(__file__).resolve().parents[2] / "models")


class Settings(BaseSettings):
    # ── App ──────────────────────────────────────────────────────
    app_name:    str = "NEXUS AI Service"
    app_version: str = "1.0.0"
    debug:       bool = False
    environment: str = "development"

    # ── Local Model Engine ───────────────────────────────────────
    local_models_dir:        str = _DEFAULT_MODELS_DIR
    default_local_model:     str = "nexus-local-llm"
    default_embed_model:     str = "all-MiniLM-L6-v2"
    default_embed_dims:      int = 384
    local_inference_threads: int = 4
    local_max_memory_mb:     int = 4096

    # ── Vector DB (Qdrant) ────────────────────────────────────────
    qdrant_url:        str = "http://localhost:6333"
    qdrant_api_key:    str = ""
    qdrant_collection: str = "nexus_docs"

    # ── PostgreSQL ────────────────────────────────────────────────
    database_url: str = "postgresql://postgres:postgres@localhost:5432/nexus_ai"

    # ── Redis ─────────────────────────────────────────────────────
    redis_url: str = "redis://localhost:6379"

    # ── Service ports ─────────────────────────────────────────────
    ai_service_port: int = 8001

    class Config:
        env_file = (_ROOT_ENV, "../../.env", ".env")
        env_file_encoding = "utf-8"
        extra = "ignore"


@lru_cache
def get_settings() -> Settings:
    st = Settings()
    if st.local_models_dir and not os.getenv("NEXUS_LOCAL_MODELS_DIR"):
        os.environ["NEXUS_LOCAL_MODELS_DIR"] = st.local_models_dir
    if st.default_local_model and not os.getenv("NEXUS_DEFAULT_LOCAL_MODEL"):
        os.environ["NEXUS_DEFAULT_LOCAL_MODEL"] = st.default_local_model
    return st


settings = get_settings()
