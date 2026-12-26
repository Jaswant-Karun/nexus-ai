"""Local CPU Embedding Abstraction (honestly reports EMBEDDING_MODEL_NOT_AVAILABLE when missing)."""

from __future__ import annotations

import importlib.util
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable


class EmbeddingError(RuntimeError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class EmbeddingHealth:
    status: str  # "READY" | "EMBEDDING_MODEL_NOT_AVAILABLE"
    model_name: str
    version: str
    dimensions: int
    runtime_installed: bool
    model_files_present: bool
    message: str


class LocalEmbeddingEngine:
    """CPU-only local embedding engine; never calls external embedding APIs or fabricates vectors."""

    def __init__(
        self,
        *,
        models_dir: Path | None = None,
        expected_dim: int = 384,
        custom_encoder: Callable[[list[str]], list[list[float]]] | None = None,
    ) -> None:
        repo_root = Path(__file__).resolve().parents[3]
        raw_dir = os.getenv("NEXUS_LOCAL_MODELS_DIR", "").strip()
        self.models_dir = (Path(raw_dir) if raw_dir else (repo_root / "models")) / "embeddings"
        if models_dir is not None:
            self.models_dir = models_dir
        self.expected_dim = expected_dim
        self.model_name = os.getenv("NEXUS_LOCAL_EMBED_MODEL", "all-MiniLM-L6-v2").strip() or "all-MiniLM-L6-v2"
        self._custom_encoder = custom_encoder

    def _has_local_weights(self) -> bool:
        if not self.models_dir.exists():
            return False
        for p in self.models_dir.rglob("*"):
            if p.is_file() and p.name != ".gitkeep":
                return True
        return False

    def get_health(self) -> EmbeddingHealth:
        if self._custom_encoder is not None:
            return EmbeddingHealth(
                status="READY",
                model_name=self.model_name,
                version="local-v1",
                dimensions=self.expected_dim,
                runtime_installed=True,
                model_files_present=True,
                message="Local embedding encoder ready.",
            )
        has_st = importlib.util.find_spec("sentence_transformers") is not None
        has_weights = self._has_local_weights()
        if has_st and has_weights:
            return EmbeddingHealth(
                status="READY",
                model_name=self.model_name,
                version="local-v1",
                dimensions=self.expected_dim,
                runtime_installed=True,
                model_files_present=True,
                message=f"Local embedding model '{self.model_name}' ready.",
            )
        return EmbeddingHealth(
            status="EMBEDDING_MODEL_NOT_AVAILABLE",
            model_name=self.model_name,
            version="unloaded",
            dimensions=self.expected_dim,
            runtime_installed=has_st,
            model_files_present=has_weights,
            message="EMBEDDING_MODEL_NOT_AVAILABLE: Local embedding weights/runtime not installed; lexical BM25 fallback active.",
        )

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        health = self.get_health()
        if health.status != "READY":
            raise EmbeddingError("EMBEDDING_MODEL_NOT_AVAILABLE", health.message)

        if self._custom_encoder is not None:
            vecs = self._custom_encoder(texts)
        else:
            from embeddings.local_embedder import embed_local

            model_path = str(self.models_dir / self.model_name)
            vecs = embed_local(texts, model_name=model_path if Path(model_path).exists() else self.model_name)

        for v in vecs:
            if len(v) != self.expected_dim:
                raise EmbeddingError(
                    "EMBEDDING_DIMENSION_MISMATCH",
                    f"Expected {self.expected_dim} dimensions, got {len(v)}.",
                )
        return vecs
