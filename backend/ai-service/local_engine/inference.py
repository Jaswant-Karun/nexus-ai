"""Bounded-concurrency and timeout-enforced local inference runner."""

from __future__ import annotations

import concurrent.futures
import time
from typing import Iterator

from local_engine.concurrency import ConcurrencyLimiter
from local_engine.config import LocalEngineConfig
from local_engine.exceptions import LocalEngineError
from local_engine.model_loader import LocalModelLoader
from local_engine.prompt_builder import normalize_messages
from local_engine.runtime import LlamaCppRuntime
from local_engine.schemas import (
    LocalGenerationRequest,
    LocalGenerationResponse,
    LocalStreamChunk,
)
from local_engine.tokenizer import count_message_tokens


class LocalInferenceRunner:
    """Executes text and streaming completions against the loaded local model."""

    def __init__(
        self,
        config: LocalEngineConfig,
        loader: LocalModelLoader,
        limiter: ConcurrencyLimiter,
        runtime: LlamaCppRuntime,
    ) -> None:
        self._config = config
        self._loader = loader
        self._limiter = limiter
        self._runtime = runtime

    def run(self, req: LocalGenerationRequest) -> LocalGenerationResponse:
        timeout_s = req.timeout_s or self._config.inference_timeout_s
        messages = normalize_messages(
            req.messages,
            require_json=(req.response_format == "json"),
        )
        import os as _os
        default_cap = "480" if req.response_format == "json" else "192"
        cpu_gen_cap = int(_os.getenv("NEXUS_LOCAL_MAX_GEN_TOKENS", default_cap))
        max_tokens = max(1, min(req.max_tokens, self._config.max_context, cpu_gen_cap))

        with self._limiter.acquire(timeout_s=min(45.0, timeout_s)):
            spec, instance, _ = self._loader.load_model(req.model_id)
            started = time.perf_counter()

            def _exec() -> dict:
                try:
                    return self._runtime.create_chat_completion(
                        instance,
                        messages=messages,
                        temperature=req.temperature,
                        max_tokens=max_tokens,
                        stream=False,
                        response_format=req.response_format,
                    )
                except TypeError:
                    return self._runtime.create_chat_completion(
                        instance,
                        messages=messages,
                        temperature=req.temperature,
                        max_tokens=max_tokens,
                        stream=False,
                    )

            pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
            future = pool.submit(_exec)
            try:
                raw = future.result(timeout=timeout_s)
            except concurrent.futures.TimeoutError as exc:
                future.cancel()
                raise LocalEngineError(
                    "INFERENCE_TIMEOUT",
                    f"Local inference timed out after {timeout_s:.1f}s.",
                    status_code=408,
                    model_id=spec.id,
                ) from exc
            except LocalEngineError:
                raise
            except Exception as exc:
                raise LocalEngineError(
                    "INFERENCE_FAILED",
                    f"Local inference failed: {exc}",
                    status_code=500,
                    model_id=spec.id,
                ) from exc
            finally:
                pool.shutdown(wait=False)

            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            choices = raw.get("choices") or []
            content = str(((choices[0].get("message") or {}).get("content") or "")) if choices else ""
            finish_reason = str(choices[0].get("finish_reason") or "stop") if choices else "stop"
            usage = raw.get("usage") or {}
            prompt_t = int(usage.get("prompt_tokens") or count_message_tokens(self._runtime, instance, messages))
            comp_t = int(usage.get("completion_tokens") or max(1, len(content.split())))
            total_t = int(usage.get("total_tokens") or (prompt_t + comp_t))
            tps = round(comp_t / max(0.001, elapsed_ms / 1000.0), 2)

            return LocalGenerationResponse(
                content=content,
                model_id=spec.id,
                prompt_tokens=prompt_t,
                completion_tokens=comp_t,
                total_tokens=total_t,
                latency_ms=elapsed_ms,
                tokens_per_second=tps,
                finish_reason=finish_reason,
            )

    def stream(self, req: LocalGenerationRequest) -> Iterator[LocalStreamChunk]:
        timeout_s = req.timeout_s or self._config.inference_timeout_s
        messages = normalize_messages(
            req.messages,
            require_json=(req.response_format == "json"),
        )
        max_tokens = max(1, min(req.max_tokens, self._config.max_context))

        with self._limiter.acquire(timeout_s=min(15.0, timeout_s)):
            spec, instance, _ = self._loader.load_model(req.model_id)
            prompt_t = count_message_tokens(self._runtime, instance, messages)
            comp_t = 0
            started = time.perf_counter()
            try:
                raw_iter = self._runtime.create_chat_completion(
                    instance,
                    messages=messages,
                    temperature=req.temperature,
                    max_tokens=max_tokens,
                    stream=True,
                )
                for chunk_text in self._runtime.iter_stream_text(raw_iter):
                    if (time.perf_counter() - started) > timeout_s:
                        raise LocalEngineError(
                            "INFERENCE_TIMEOUT",
                            f"Local streaming inference exceeded {timeout_s:.1f}s.",
                            status_code=408,
                            model_id=spec.id,
                        )
                    comp_t += max(1, len(chunk_text.split()))
                    yield LocalStreamChunk(type="delta", content=chunk_text, model_id=spec.id)
            except LocalEngineError:
                raise
            except Exception as exc:
                raise LocalEngineError(
                    "INFERENCE_FAILED",
                    f"Local streaming inference failed: {exc}",
                    status_code=500,
                    model_id=spec.id,
                ) from exc

            yield LocalStreamChunk(
                type="done",
                model_id=spec.id,
                prompt_tokens=prompt_t,
                completion_tokens=comp_t,
                total_tokens=prompt_t + comp_t,
            )
