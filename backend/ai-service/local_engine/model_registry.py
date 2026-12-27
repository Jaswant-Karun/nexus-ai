"""Local model registry scanning models/llm/ without external network calls."""

from __future__ import annotations

import re
from pathlib import Path

from local_engine.config import LocalEngineConfig
from local_engine.exceptions import LocalEngineError
from local_engine.schemas import LocalModelSpec


def _infer_quantization(filename: str) -> str:
    m = re.search(r"(Q[2-8]_[A-Z0-9_]+|F16|BF16|IQ[1-4]_[A-Z0-9]+)", filename, re.I)
    return m.group(1).upper() if m else "GGUF"


def _estimate_ram_mb(size_bytes: int) -> int:
    if size_bytes <= 0:
        return 1024
    # GGUF weights + KV cache + runtime overhead (~1.35x file size, minimum 512 MB)
    return max(512, int((size_bytes / (1024 * 1024)) * 1.35) + 256)


class LocalModelRegistry:
    """Tracks locally installed GGUF models inside configured models_dir/llm."""

    def __init__(self, config: LocalEngineConfig) -> None:
        self._config = config

    @property
    def llm_dir(self) -> Path:
        return self._config.models_dir / "llm"

    def scan_installed(self, loaded_model_id: str | None = None) -> list[LocalModelSpec]:
        if not self._config.models_dir.exists() or not self.llm_dir.exists():
            return []

        specs: list[LocalModelSpec] = []
        for path in sorted(self.llm_dir.glob("*.gguf")):
            if not path.is_file():
                continue
            size_bytes = path.stat().st_size
            model_id = path.stem
            specs.append(
                LocalModelSpec(
                    id=model_id,
                    name=model_id.replace("-", " ").replace("_", " "),
                    filename=path.name,
                    format="gguf",
                    quantization=_infer_quantization(path.name),
                    version="local",
                    context_window=self._config.max_context,
                    estimated_ram_mb=_estimate_ram_mb(size_bytes),
                    size_bytes=size_bytes,
                    installed=True,
                    loaded=(loaded_model_id == model_id),
                )
            )
        return specs

    def resolve_model_path(self, model_id: str) -> tuple[LocalModelSpec, Path]:
        if not self._config.models_dir.exists() or not self.llm_dir.exists():
            raise LocalEngineError(
                "MODEL_NOT_INSTALLED",
                "Local models directory does not exist. Place a quantized .gguf model in models/llm/ (see MODEL_SETUP.md).",
                status_code=503,
                model_id=model_id,
            )

        installed = self.scan_installed()
        if not installed:
            raise LocalEngineError(
                "MODEL_NOT_INSTALLED",
                "No .gguf models found in models/llm/. Download a compatible CPU model manually (see MODEL_SETUP.md).",
                status_code=503,
                model_id=model_id,
            )

        cleaned = (model_id or "").strip()
        if not cleaned or cleaned.lower() in {"auto", "default", "nexus-local-llm"}:
            dm = (self._config.default_model or "").strip()
            if dm and dm.lower() not in {"auto", "default", "nexus-local-llm"}:
                cleaned = dm
            else:
                # Prefer primary larger instruction model (e.g. 1.5B) over smaller fallback (0.5B)
                preferred = sorted(installed, key=lambda s: s.size_bytes, reverse=True)[0]
                return preferred, self._safe_join(preferred.filename)

        # Reject path traversal or arbitrary filesystem paths
        if "/" in cleaned or "\\" in cleaned or ".." in cleaned:
            raise LocalEngineError(
                "INVALID_MODEL_CONFIGURATION",
                "Model identifier must be a registered model ID, not a filesystem path.",
                status_code=400,
                model_id=cleaned,
            )

        for spec in installed:
            if spec.id == cleaned or spec.filename == cleaned or spec.id.lower() == cleaned.lower():
                return spec, self._safe_join(spec.filename)

        raise LocalEngineError(
            "MODEL_NOT_FOUND",
            f"Requested local model '{cleaned}' is not installed in models/llm/.",
            status_code=404,
            model_id=cleaned,
        )

    def _safe_join(self, filename: str) -> Path:
        base = self.llm_dir.resolve()
        candidate = (base / filename).resolve()
        if base not in candidate.parents:
            raise LocalEngineError(
                "INVALID_MODEL_CONFIGURATION",
                "Resolved model path escapes configured models directory.",
                status_code=400,
            )
        return candidate
