"""
NEXUS AI Service — Centralised configuration.
All secrets are loaded from environment variables / .env file.
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings

_ROOT_ENV = str(Path(__file__).resolve().parents[2] / ".env")


class Settings(BaseSettings):
    # ── App ──────────────────────────────────────────────────────
    app_name:    str = "NEXUS AI Service"
    app_version: str = "1.0.0"
    debug:       bool = False
    environment: str = "development"

    # ── AI Providers ─────────────────────────────────────────────
    openai_api_key:    str = ""
    anthropic_api_key: str = ""
    google_ai_api_key: str = ""
    google_ai_model:   str = "gemini-2.5-flash"
    xai_api_key:       str = ""
    deepseek_api_key:  str = ""
    cohere_api_key:    str = ""
    ollama_enabled:    str = "false"
    ollama_base_url:   str = "http://127.0.0.1:11434"
    ai_provider_priority: str = ""

    # ── Default models ───────────────────────────────────────────
    default_llm_model:       str = "gpt-4o"
    default_embed_model:     str = "text-embedding-3-small"
    default_embed_dims:      int = 1536
    fast_llm_model:          str = "gpt-4o-mini"
    strong_llm_model:        str = "gpt-4o"
    anthropic_model:         str = "claude-3-5-sonnet-20241022"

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
    if st.openai_api_key and not os.getenv("OPENAI_API_KEY"):
        os.environ["OPENAI_API_KEY"] = st.openai_api_key
    if st.anthropic_api_key and not os.getenv("ANTHROPIC_API_KEY"):
        os.environ["ANTHROPIC_API_KEY"] = st.anthropic_api_key
    if st.google_ai_api_key and not os.getenv("GOOGLE_AI_API_KEY"):
        os.environ["GOOGLE_AI_API_KEY"] = st.google_ai_api_key
    if st.google_ai_model and not os.getenv("GOOGLE_AI_MODEL"):
        os.environ["GOOGLE_AI_MODEL"] = st.google_ai_model
    if st.xai_api_key and not os.getenv("XAI_API_KEY"):
        os.environ["XAI_API_KEY"] = st.xai_api_key
    if st.deepseek_api_key and not os.getenv("DEEPSEEK_API_KEY"):
        os.environ["DEEPSEEK_API_KEY"] = st.deepseek_api_key
    if st.cohere_api_key and not os.getenv("COHERE_API_KEY"):
        os.environ["COHERE_API_KEY"] = st.cohere_api_key
    if st.ollama_enabled and not os.getenv("OLLAMA_ENABLED"):
        os.environ["OLLAMA_ENABLED"] = st.ollama_enabled
    if st.ollama_base_url and not os.getenv("OLLAMA_BASE_URL"):
        os.environ["OLLAMA_BASE_URL"] = st.ollama_base_url
    if st.ai_provider_priority and not os.getenv("AI_PROVIDER_PRIORITY"):
        os.environ["AI_PROVIDER_PRIORITY"] = st.ai_provider_priority
    return st


settings = get_settings()

