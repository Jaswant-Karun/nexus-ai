"""Local CPU inference runtime adapter (llama-cpp-python)."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any, Iterator

from local_engine.exceptions import LocalEngineError


def is_llama_cpp_installed() -> bool:
    return importlib.util.find_spec("llama_cpp") is not None


class LlamaCppRuntime:
    """Wraps llama_cpp.Llama for CPU-only quantized GGUF inference."""

    name = "llama-cpp-python"

    def load(self, model_path: Path, *, n_ctx: int, n_threads: int) -> Any:
        if not is_llama_cpp_installed():
            raise LocalEngineError(
                "MODEL_LOAD_FAILED",
                "llama-cpp-python runtime is not installed. See backend/ai-service/local_engine/MODEL_SETUP.md for CPU installation.",
                status_code=503,
                model_id=model_path.stem,
            )
        try:
            from llama_cpp import Llama  # type: ignore[import-untyped]

            return Llama(
                model_path=str(model_path),
                n_ctx=n_ctx,
                n_threads=n_threads,
                n_gpu_layers=0,
                verbose=False,
            )
        except Exception as exc:
            raise LocalEngineError(
                "MODEL_LOAD_FAILED",
                f"Failed to load GGUF model '{model_path.name}': {exc}",
                status_code=500,
                model_id=model_path.stem,
            ) from exc

    def create_chat_completion(
        self,
        instance: Any,
        *,
        messages: list[dict[str, str]],
        temperature: float,
        max_tokens: int,
        stream: bool = False,
        response_format: str = "text",
    ) -> Any:
        kwargs: dict[str, Any] = {
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": stream,
        }
        if response_format == "json" and not stream:
            kwargs["response_format"] = {"type": "json_object"}
        try:
            return instance.create_chat_completion(**kwargs)
        except TypeError:
            kwargs.pop("response_format", None)
            return instance.create_chat_completion(**kwargs)

    def iter_stream_text(self, stream_iter: Iterator[dict[str, Any]]) -> Iterator[str]:
        for chunk in stream_iter:
            choices = chunk.get("choices") or []
            if not choices:
                continue
            delta = choices[0].get("delta") or {}
            text = delta.get("content")
            if text:
                yield str(text)

    def count_tokens(self, instance: Any, text: str) -> int:
        try:
            if hasattr(instance, "tokenize"):
                return len(instance.tokenize(text.encode("utf-8", errors="ignore")))
        except Exception:
            pass
        return max(1, len(text.split()))
