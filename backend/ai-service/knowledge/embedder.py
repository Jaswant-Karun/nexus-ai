"""Local CPU Embedding Abstraction (ONNX Runtime + tokenizers, or sentence-transformers).
Honestly reports EMBEDDING_MODEL_NOT_AVAILABLE when weights or runtime are missing.
"""

from __future__ import annotations

import importlib.util
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import numpy as np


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
        self._lock = threading.RLock()
        self._ort_session: Any = None
        self._tokenizer: Any = None

    def _onnx_paths(self) -> tuple[Path, Path]:
        base = self.models_dir / self.model_name
        onnx_path = base / "onnx" / "model.onnx"
        if not onnx_path.exists():
            onnx_path = base / "model.onnx"
        tok_path = base / "tokenizer.json"
        return onnx_path, tok_path

    def _has_onnx_files(self) -> bool:
        onnx_path, tok_path = self._onnx_paths()
        return onnx_path.is_file() and tok_path.is_file()

    def _has_local_weights(self) -> bool:
        if not self.models_dir.exists():
            return False
        if self._has_onnx_files():
            return True
        for p in self.models_dir.rglob("*"):
            if p.is_file() and p.name != ".gitkeep":
                return True
        return False

    def _is_onnx_runtime_installed(self) -> bool:
        return (
            importlib.util.find_spec("onnxruntime") is not None
            and importlib.util.find_spec("tokenizers") is not None
        )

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

        onnx_ok = self._is_onnx_runtime_installed() and self._has_onnx_files()
        if onnx_ok:
            return EmbeddingHealth(
                status="READY",
                model_name=self.model_name,
                version="onnx-cpu-v1",
                dimensions=self.expected_dim,
                runtime_installed=True,
                model_files_present=True,
                message=f"Local ONNX embedding model '{self.model_name}' ready ({self.expected_dim}-dim CPU).",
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
            runtime_installed=self._is_onnx_runtime_installed() or has_st,
            model_files_present=has_weights,
            message="EMBEDDING_MODEL_NOT_AVAILABLE: Local embedding weights/runtime not installed; lexical BM25 fallback active.",
        )

    def _ensure_onnx_loaded(self) -> tuple[Any, Any]:
        with self._lock:
            if self._ort_session is not None and self._tokenizer is not None:
                return self._ort_session, self._tokenizer

            import onnxruntime as ort  # type: ignore[import-untyped]
            from tokenizers import Tokenizer  # type: ignore[import-untyped]

            onnx_path, tok_path = self._onnx_paths()
            tokenizer = Tokenizer.from_file(str(tok_path))
            if hasattr(tokenizer, "enable_truncation"):
                tokenizer.enable_truncation(max_length=256)
                tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
            else:
                from tokenizers import Padding, Truncation  # type: ignore[import-untyped]

                tokenizer.truncation = Truncation(max_length=256)
                tokenizer.padding = Padding(pad_id=0, pad_token="[PAD]")
                tokenizer = tokenizer.compile()

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = int(os.getenv("NEXUS_LOCAL_INFERENCE_THREADS", "4"))
            session = ort.InferenceSession(
                str(onnx_path),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            self._ort_session = session
            self._tokenizer = tokenizer
            return session, tokenizer

    def _embed_onnx(self, texts: list[str], batch_size: int = 32) -> list[list[float]]:
        session, tokenizer = self._ensure_onnx_loaded()
        input_names = {inp.name for inp in session.get_inputs()}
        all_vectors: list[list[float]] = []

        for start in range(0, len(texts), batch_size):
            batch = [t if t.strip() else " " for t in texts[start : start + batch_size]]
            encodings = tokenizer.encode_batch(batch)
            input_ids = np.array([e.ids for e in encodings], dtype=np.int64)
            attention_mask = np.array([e.attention_mask for e in encodings], dtype=np.int64)
            feeds: dict[str, Any] = {
                "input_ids": input_ids,
                "attention_mask": attention_mask,
            }
            if "token_type_ids" in input_names:
                feeds["token_type_ids"] = np.array([e.type_ids for e in encodings], dtype=np.int64)

            outputs = session.run(None, feeds)
            token_embeddings = outputs[0]  # (B, seq_len, hidden_dim)

            mask_expanded = np.expand_dims(attention_mask, axis=-1).astype(np.float32)
            summed = np.sum(token_embeddings * mask_expanded, axis=1)
            counts = np.clip(np.sum(mask_expanded, axis=1), a_min=1e-9, a_max=None)
            pooled = summed / counts

            norms = np.linalg.norm(pooled, axis=1, keepdims=True)
            normalized = pooled / np.clip(norms, a_min=1e-12, a_max=None)
            all_vectors.extend(normalized.astype(np.float32).tolist())

        return all_vectors

    def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        health = self.get_health()
        if health.status != "READY":
            raise EmbeddingError("EMBEDDING_MODEL_NOT_AVAILABLE", health.message)

        if self._custom_encoder is not None:
            vecs = self._custom_encoder(texts)
        elif self._is_onnx_runtime_installed() and self._has_onnx_files():
            vecs = self._embed_onnx(texts)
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
