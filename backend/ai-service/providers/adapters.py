"""Provider-specific adapters (Gemini, OpenAI, Anthropic, xAI Grok, DeepSeek, Ollama)."""

from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from typing import Any, Iterator

import httpx

from providers.base import (
    BaseLLMProvider,
    ChatRequestPayload,
    EmbeddingResult,
    ProviderError,
    ProviderHealth,
    ProviderResponse,
    StreamChunk,
)
from providers.registry import PROVIDER_SPECS, list_models


def _default_timeout_s(req: ChatRequestPayload | None = None) -> float:
    if req and req.timeout_s is not None:
        return req.timeout_s
    return float(os.getenv("AI_REQUEST_TIMEOUT_S", "45.0"))


def _connect_timeout_s() -> float:
    return float(os.getenv("AI_CONNECT_TIMEOUT_S", "5.0"))


def _build_client(timeout_s: float) -> httpx.Client:
    return httpx.Client(
        timeout=httpx.Timeout(connect=_connect_timeout_s(), read=timeout_s, write=timeout_s, pool=5.0),
        follow_redirects=True,
    )


def _extract_error_message(res: httpx.Response) -> str:
    try:
        payload = res.json()
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if err:
                return str(err)
            if payload.get("message"):
                return str(payload["message"])
            if payload.get("detail"):
                return str(payload["detail"])
    except Exception:
        pass
    return res.text or f"HTTP {res.status_code}"


class OpenAICompatibleAdapter(BaseLLMProvider):
    """Shared HTTP adapter for OpenAI, xAI Grok, DeepSeek, and Ollama OpenAI-compatible APIs."""

    def __init__(self, provider_id: str) -> None:
        spec = PROVIDER_SPECS[provider_id]
        self.id = spec.id
        self.name = spec.name
        self._env_key = spec.env_key
        self._default_base_url = spec.default_base_url
        self._base_url_env = spec.base_url_env
        self._requires_api_key = spec.requires_api_key

    def _api_key(self) -> str:
        if not self._env_key:
            return ""
        return os.getenv(self._env_key, "").strip()

    def _base_url(self) -> str:
        if self._base_url_env:
            override = os.getenv(self._base_url_env, "").strip()
            if override:
                return override.rstrip("/")
        return self._default_base_url.rstrip("/")

    def is_available(self, check_live: bool = False) -> bool:
        if self._requires_api_key:
            return bool(self._api_key())
        return False

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        configured = self.is_available(check_live=False)
        model_ids = [m.id for m in list_models() if m.provider == self.id]
        default_model = model_ids[0] if model_ids else ""
        checked_at = datetime.now(timezone.utc).isoformat()
        if not configured:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=False,
                available=False,
                status="unconfigured",
                base_url=self._base_url(),
                models=model_ids,
                error=f"Missing {self._env_key}",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="missing_credentials",
            )
        if not check_live:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=True,
                status="healthy",
                base_url=self._base_url(),
                models=model_ids,
                reachable=True,
                default_model=default_model,
                last_checked_at=checked_at,
            )
        started = time.perf_counter()
        try:
            with _build_client(5.0) as client:
                res = client.get(f"{self._base_url()}/models", headers=self._headers())
            latency = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code < 400:
                return ProviderHealth(
                    id=self.id,
                    name=self.name,
                    configured=True,
                    available=True,
                    status="healthy",
                    base_url=self._base_url(),
                    models=model_ids,
                    latency_ms=latency,
                    reachable=True,
                    default_model=default_model,
                    last_checked_at=checked_at,
                )
            err = ProviderError(res.status_code, _extract_error_message(res), provider=self.id)
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="unavailable" if err.reason == "auth_error" else "degraded",
                base_url=self._base_url(),
                models=model_ids,
                latency_ms=latency,
                error=err.message,
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category=err.reason,
            )
        except httpx.TimeoutException as exc:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="degraded",
                base_url=self._base_url(),
                models=model_ids,
                error=f"{self.name} health check timed out",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="timeout",
            )
        except httpx.HTTPError as exc:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="unavailable",
                base_url=self._base_url(),
                models=model_ids,
                error=f"{self.name} unreachable",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="connection",
            )

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        key = self._api_key()
        if key:
            headers["Authorization"] = f"Bearer {key}"
        return headers

    def _chat_endpoint(self) -> str:
        return f"{self._base_url()}/chat/completions"

    def _embed_endpoint(self) -> str:
        return f"{self._base_url()}/embeddings"

    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        if self._requires_api_key and not self._api_key():
            raise ProviderError(
                503,
                f"{self.name} is not configured (missing {self._env_key}).",
                provider=self.id,
                model=api_model,
                reason="missing_credentials",
            )

        body: dict[str, Any] = {
            "model": api_model,
            "messages": req.messages,
            "temperature": req.temperature,
            "max_tokens": req.max_tokens,
            "stream": False,
        }
        if req.response_format == "json" and self.id in {"openai", "deepseek", "ollama"}:
            body["response_format"] = {"type": "json_object"}

        started = time.perf_counter()
        try:
            with _build_client(_default_timeout_s(req)) as client:
                res = client.post(self._chat_endpoint(), headers=self._headers(), json=body)
        except httpx.TimeoutException as exc:
            raise ProviderError(
                408,
                f"{self.name} request timed out: {exc}",
                provider=self.id,
                model=api_model,
                reason="timeout",
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderError(
                503,
                f"{self.name} connection failed: {exc}",
                provider=self.id,
                model=api_model,
                reason="connection",
            ) from exc

        if res.status_code >= 400:
            raise ProviderError(
                res.status_code,
                _extract_error_message(res),
                provider=self.id,
                model=api_model,
            )

        data = res.json()
        choice = (data.get("choices") or [{}])[0]
        content = ((choice.get("message") or {}).get("content")) or ""
        usage = data.get("usage") or {}
        prompt_t = int(usage.get("prompt_tokens") or 0)
        comp_t = int(usage.get("completion_tokens") or 0)
        total_t = int(usage.get("total_tokens") or (prompt_t + comp_t))

        return ProviderResponse(
            content=content,
            model=api_model,
            provider=self.id,
            api_model=str(data.get("model") or api_model),
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=total_t,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            finish_reason=str(choice.get("finish_reason") or "stop"),
        )

    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        if self._requires_api_key and not self._api_key():
            raise ProviderError(
                503,
                f"{self.name} is not configured (missing {self._env_key}).",
                provider=self.id,
                model=api_model,
                reason="missing_credentials",
            )

        body: dict[str, Any] = {
            "model": api_model,
            "messages": req.messages,
            "temperature": req.temperature,
            "max_tokens": req.max_tokens,
            "stream": True,
        }
        if req.response_format == "json" and self.id in {"openai", "deepseek", "ollama"}:
            body["response_format"] = {"type": "json_object"}

        prompt_t = 0
        comp_t = 0
        total_t = 0

        try:
            with _build_client(_default_timeout_s(req)) as client:
                with client.stream("POST", self._chat_endpoint(), headers=self._headers(), json=body) as res:
                    if res.status_code >= 400:
                        raw_err = res.read().decode("utf-8", errors="ignore")
                        raise ProviderError(
                            res.status_code,
                            raw_err or f"HTTP {res.status_code}",
                            provider=self.id,
                            model=api_model,
                        )
                    for line in res.iter_lines():
                        if not line:
                            continue
                        stripped = line.strip()
                        if not stripped.startswith("data:"):
                            continue
                        payload_str = stripped[5:].strip()
                        if payload_str == "[DONE]":
                            break
                        try:
                            frame = json.loads(payload_str)
                        except json.JSONDecodeError:
                            continue
                        usage = frame.get("usage")
                        if isinstance(usage, dict):
                            prompt_t = int(usage.get("prompt_tokens") or prompt_t)
                            comp_t = int(usage.get("completion_tokens") or comp_t)
                            total_t = int(usage.get("total_tokens") or (prompt_t + comp_t))
                        delta = ((frame.get("choices") or [{}])[0]).get("delta") or {}
                        text = delta.get("content")
                        if text:
                            yield StreamChunk(
                                type="delta",
                                content=text,
                                model=api_model,
                                provider=self.id,
                            )
        except httpx.TimeoutException as exc:
            raise ProviderError(
                408,
                f"{self.name} stream timed out: {exc}",
                provider=self.id,
                model=api_model,
                reason="timeout",
            ) from exc
        except httpx.HTTPError as exc:
            raise ProviderError(
                503,
                f"{self.name} stream connection failed: {exc}",
                provider=self.id,
                model=api_model,
                reason="connection",
            ) from exc

        yield StreamChunk(
            type="done",
            model=api_model,
            provider=self.id,
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=total_t,
        )

    def embed(self, texts: list[str], api_model: str) -> EmbeddingResult:
        if self._requires_api_key and not self._api_key():
            raise ProviderError(
                503,
                f"{self.name} is not configured (missing {self._env_key}).",
                provider=self.id,
                model=api_model,
                reason="missing_credentials",
            )
        if not texts:
            return EmbeddingResult(embeddings=[], model=api_model, provider=self.id, dimensions=0)

        started = time.perf_counter()
        try:
            with _build_client(30.0) as client:
                res = client.post(
                    self._embed_endpoint(),
                    headers=self._headers(),
                    json={"model": api_model, "input": texts},
                )
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"{self.name} embeddings timed out: {exc}", provider=self.id, model=api_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"{self.name} embeddings failed: {exc}", provider=self.id, model=api_model, reason="connection") from exc

        if res.status_code >= 400:
            raise ProviderError(res.status_code, _extract_error_message(res), provider=self.id, model=api_model)

        data = res.json()
        vectors = [item["embedding"] for item in data.get("data", [])]
        usage = data.get("usage") or {}
        total_tokens = int(usage.get("total_tokens") or 0)
        dims = len(vectors[0]) if vectors else 0
        return EmbeddingResult(
            embeddings=vectors,
            model=api_model,
            provider=self.id,
            dimensions=dims,
            total_tokens=total_tokens,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
        )


class GeminiAdapter(BaseLLMProvider):
    """Google Gemini REST API adapter (chat, JSON output, streaming SSE, embeddings)."""

    id = "gemini"
    name = "Google Gemini"

    def _api_key(self) -> str:
        return os.getenv("GOOGLE_AI_API_KEY", "").strip()

    def _base_url(self) -> str:
        return PROVIDER_SPECS["gemini"].default_base_url

    def is_available(self, check_live: bool = False) -> bool:
        if not self._api_key():
            return False
        if check_live:
            return self.health_check(check_live=True).available
        return True

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        configured = bool(self._api_key())
        model_ids = [m.id for m in list_models() if m.provider == self.id]
        default_model = os.getenv("GOOGLE_AI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
        checked_at = datetime.now(timezone.utc).isoformat()
        if not configured:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=False,
                available=False,
                status="unconfigured",
                base_url=self._base_url(),
                models=model_ids,
                error="Missing GOOGLE_AI_API_KEY",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="missing_credentials",
            )
        if not check_live:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=True,
                status="healthy",
                base_url=self._base_url(),
                models=model_ids,
                reachable=True,
                default_model=default_model,
                last_checked_at=checked_at,
            )

        started = time.perf_counter()
        try:
            with _build_client(5.0) as client:
                res = client.get(
                    f"{self._base_url()}/models",
                    headers={"x-goog-api-key": self._api_key()},
                )
            latency = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code < 400:
                return ProviderHealth(
                    id=self.id,
                    name=self.name,
                    configured=True,
                    available=True,
                    status="healthy",
                    base_url=self._base_url(),
                    models=model_ids,
                    latency_ms=latency,
                    reachable=True,
                    default_model=default_model,
                    last_checked_at=checked_at,
                )
            err = ProviderError(res.status_code, _extract_error_message(res), provider=self.id)
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="unavailable" if err.reason == "auth_error" else "degraded",
                base_url=self._base_url(),
                models=model_ids,
                latency_ms=latency,
                error=err.message,
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category=err.reason,
            )
        except httpx.TimeoutException:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="degraded",
                base_url=self._base_url(),
                models=model_ids,
                error="Gemini health check timed out",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="timeout",
            )
        except httpx.HTTPError:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=True,
                available=False,
                status="unavailable",
                base_url=self._base_url(),
                models=model_ids,
                error="Gemini API unreachable",
                reachable=False,
                default_model=default_model,
                last_checked_at=checked_at,
                last_error_category="connection",
            )

    @staticmethod
    def _build_payload(req: ChatRequestPayload) -> dict[str, Any]:
        system_parts: list[str] = []
        contents: list[dict[str, Any]] = []
        for m in req.messages:
            role = m.get("role", "user")
            text = m.get("content", "")
            if role == "system":
                system_parts.append(text)
            elif role == "assistant":
                contents.append({"role": "model", "parts": [{"text": text}]})
            else:
                contents.append({"role": "user", "parts": [{"text": text}]})
        if not contents:
            contents = [{"role": "user", "parts": [{"text": "Hello"}]}]

        gen_cfg: dict[str, Any] = {
            "temperature": min(max(req.temperature, 0.0), 1.0),
            "maxOutputTokens": req.max_tokens,
        }
        if req.response_format == "json":
            gen_cfg["responseMimeType"] = "application/json"

        payload: dict[str, Any] = {"contents": contents, "generationConfig": gen_cfg}
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        return payload

    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        api_key = self._api_key()
        if not api_key:
            raise ProviderError(
                503,
                "Google Gemini is not configured (missing GOOGLE_AI_API_KEY).",
                provider=self.id,
                model=api_model,
                reason="missing_credentials",
            )

        clean_model = api_model.removeprefix("models/")
        url = f"{self._base_url()}/models/{clean_model}:generateContent"
        started = time.perf_counter()

        try:
            with _build_client(_default_timeout_s(req)) as client:
                res = client.post(
                    url,
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                    json=self._build_payload(req),
                )
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"Gemini request timed out: {exc}", provider=self.id, model=clean_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"Gemini connection failed: {exc}", provider=self.id, model=clean_model, reason="connection") from exc

        if res.status_code >= 400:
            raise ProviderError(res.status_code, _extract_error_message(res), provider=self.id, model=clean_model)

        data = res.json()
        candidates = data.get("candidates") or []
        parts = (candidates[0].get("content") or {}).get("parts", []) if candidates else []
        text = "".join(p.get("text", "") for p in parts)
        usage = data.get("usageMetadata") or {}
        prompt_t = int(usage.get("promptTokenCount") or 0)
        comp_t = int(usage.get("candidatesTokenCount") or 0)
        total_t = int(usage.get("totalTokenCount") or (prompt_t + comp_t))

        return ProviderResponse(
            content=text,
            model=clean_model,
            provider=self.id,
            api_model=clean_model,
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=total_t,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            finish_reason=str(candidates[0].get("finishReason", "STOP")) if candidates else "STOP",
        )

    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        api_key = self._api_key()
        if not api_key:
            raise ProviderError(
                503,
                "Google Gemini is not configured (missing GOOGLE_AI_API_KEY).",
                provider=self.id,
                model=api_model,
                reason="missing_credentials",
            )

        clean_model = api_model.removeprefix("models/")
        url = f"{self._base_url()}/models/{clean_model}:streamGenerateContent"
        prompt_t = 0
        comp_t = 0
        total_t = 0

        try:
            with _build_client(_default_timeout_s(req)) as client:
                with client.stream(
                    "POST",
                    url,
                    params={"alt": "sse"},
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                    json=self._build_payload(req),
                ) as res:
                    if res.status_code >= 400:
                        raw_err = res.read().decode("utf-8", errors="ignore")
                        raise ProviderError(res.status_code, raw_err or f"HTTP {res.status_code}", provider=self.id, model=clean_model)

                    for line in res.iter_lines():
                        if not line:
                            continue
                        stripped = line.strip()
                        if not stripped.startswith("data:"):
                            continue
                        payload_str = stripped[5:].strip()
                        if not payload_str or payload_str == "[DONE]":
                            continue
                        try:
                            frame = json.loads(payload_str)
                        except json.JSONDecodeError:
                            continue
                        usage = frame.get("usageMetadata") or {}
                        if usage:
                            prompt_t = int(usage.get("promptTokenCount") or prompt_t)
                            comp_t = int(usage.get("candidatesTokenCount") or comp_t)
                            total_t = int(usage.get("totalTokenCount") or (prompt_t + comp_t))
                        candidates = frame.get("candidates") or []
                        if candidates:
                            parts = (candidates[0].get("content") or {}).get("parts", [])
                            chunk_text = "".join(p.get("text", "") for p in parts)
                            if chunk_text:
                                yield StreamChunk(type="delta", content=chunk_text, model=clean_model, provider=self.id)
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"Gemini stream timed out: {exc}", provider=self.id, model=clean_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"Gemini stream failed: {exc}", provider=self.id, model=clean_model, reason="connection") from exc

        yield StreamChunk(
            type="done",
            model=clean_model,
            provider=self.id,
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=total_t,
        )

    def embed(self, texts: list[str], api_model: str) -> EmbeddingResult:
        api_key = self._api_key()
        if not api_key:
            raise ProviderError(503, "Google Gemini is not configured.", provider=self.id, model=api_model, reason="missing_credentials")
        if not texts:
            return EmbeddingResult(embeddings=[], model=api_model, provider=self.id, dimensions=0)

        clean_model = api_model.removeprefix("models/")
        url = f"{self._base_url()}/models/{clean_model}:batchEmbedContents"
        started = time.perf_counter()
        requests_payload = [
            {"model": f"models/{clean_model}", "content": {"parts": [{"text": t}]}}
            for t in texts
        ]
        try:
            with _build_client(30.0) as client:
                res = client.post(
                    url,
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                    json={"requests": requests_payload},
                )
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"Gemini embeddings timed out: {exc}", provider=self.id, model=clean_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"Gemini embeddings failed: {exc}", provider=self.id, model=clean_model, reason="connection") from exc

        if res.status_code >= 400:
            raise ProviderError(res.status_code, _extract_error_message(res), provider=self.id, model=clean_model)

        data = res.json()
        vectors = [item.get("values", []) for item in data.get("embeddings", [])]
        dims = len(vectors[0]) if vectors else 0
        token_est = sum(max(1, len(t.split())) for t in texts)
        return EmbeddingResult(
            embeddings=vectors,
            model=clean_model,
            provider=self.id,
            dimensions=dims,
            total_tokens=token_est,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
        )


class AnthropicAdapter(BaseLLMProvider):
    """Anthropic Claude Messages REST adapter."""

    id = "anthropic"
    name = "Anthropic"

    def _api_key(self) -> str:
        return os.getenv("ANTHROPIC_API_KEY", "").strip()

    def _base_url(self) -> str:
        return PROVIDER_SPECS["anthropic"].default_base_url

    def is_available(self, check_live: bool = False) -> bool:
        return bool(self._api_key())

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        configured = self.is_available()
        model_ids = [m.id for m in list_models() if m.provider == self.id]
        return ProviderHealth(
            id=self.id,
            name=self.name,
            configured=configured,
            available=configured,
            status="healthy" if configured else "unconfigured",
            base_url=self._base_url(),
            models=model_ids,
            error=None if configured else "Missing ANTHROPIC_API_KEY",
        )

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-key": self._api_key(),
            "anthropic-version": "2023-06-01",
        }

    @staticmethod
    def _build_body(req: ChatRequestPayload, api_model: str, stream: bool) -> dict[str, Any]:
        sys_parts: list[str] = []
        msgs: list[dict[str, str]] = []
        for m in req.messages:
            if m.get("role") == "system":
                sys_parts.append(m.get("content", ""))
            else:
                role = "assistant" if m.get("role") == "assistant" else "user"
                msgs.append({"role": role, "content": m.get("content", "")})
        if req.response_format == "json":
            sys_parts.append("Respond ONLY with valid JSON. Do not include markdown fences.")
        if not msgs:
            msgs = [{"role": "user", "content": "Hello"}]
        body: dict[str, Any] = {
            "model": api_model,
            "messages": msgs,
            "max_tokens": req.max_tokens,
            "temperature": min(max(req.temperature, 0.0), 1.0),
            "stream": stream,
        }
        if sys_parts:
            body["system"] = "\n\n".join(sys_parts)
        return body

    def chat(self, req: ChatRequestPayload, api_model: str) -> ProviderResponse:
        if not self._api_key():
            raise ProviderError(503, "Anthropic is not configured (missing ANTHROPIC_API_KEY).", provider=self.id, model=api_model, reason="missing_credentials")
        started = time.perf_counter()
        try:
            with _build_client(_default_timeout_s(req)) as client:
                res = client.post(
                    f"{self._base_url()}/messages",
                    headers=self._headers(),
                    json=self._build_body(req, api_model, stream=False),
                )
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"Anthropic request timed out: {exc}", provider=self.id, model=api_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"Anthropic connection failed: {exc}", provider=self.id, model=api_model, reason="connection") from exc

        if res.status_code >= 400:
            raise ProviderError(res.status_code, _extract_error_message(res), provider=self.id, model=api_model)

        data = res.json()
        blocks = data.get("content") or []
        text = "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
        usage = data.get("usage") or {}
        prompt_t = int(usage.get("input_tokens") or 0)
        comp_t = int(usage.get("output_tokens") or 0)
        return ProviderResponse(
            content=text,
            model=api_model,
            provider=self.id,
            api_model=str(data.get("model") or api_model),
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=prompt_t + comp_t,
            latency_ms=round((time.perf_counter() - started) * 1000, 2),
            finish_reason=str(data.get("stop_reason") or "stop"),
        )

    def stream(self, req: ChatRequestPayload, api_model: str) -> Iterator[StreamChunk]:
        if not self._api_key():
            raise ProviderError(503, "Anthropic is not configured (missing ANTHROPIC_API_KEY).", provider=self.id, model=api_model, reason="missing_credentials")

        prompt_t = 0
        comp_t = 0
        try:
            with _build_client(_default_timeout_s(req)) as client:
                with client.stream(
                    "POST",
                    f"{self._base_url()}/messages",
                    headers=self._headers(),
                    json=self._build_body(req, api_model, stream=True),
                ) as res:
                    if res.status_code >= 400:
                        raw_err = res.read().decode("utf-8", errors="ignore")
                        raise ProviderError(res.status_code, raw_err or f"HTTP {res.status_code}", provider=self.id, model=api_model)
                    for line in res.iter_lines():
                        if not line:
                            continue
                        stripped = line.strip()
                        if not stripped.startswith("data:"):
                            continue
                        try:
                            frame = json.loads(stripped[5:].strip())
                        except json.JSONDecodeError:
                            continue
                        ftype = frame.get("type")
                        if ftype == "message_start":
                            prompt_t = int(((frame.get("message") or {}).get("usage") or {}).get("input_tokens") or 0)
                        elif ftype == "content_block_delta":
                            delta_text = (frame.get("delta") or {}).get("text")
                            if delta_text:
                                yield StreamChunk(type="delta", content=delta_text, model=api_model, provider=self.id)
                        elif ftype == "message_delta":
                            comp_t = int((frame.get("usage") or {}).get("output_tokens") or comp_t)
        except httpx.TimeoutException as exc:
            raise ProviderError(408, f"Anthropic stream timed out: {exc}", provider=self.id, model=api_model, reason="timeout") from exc
        except httpx.HTTPError as exc:
            raise ProviderError(503, f"Anthropic stream failed: {exc}", provider=self.id, model=api_model, reason="connection") from exc

        yield StreamChunk(
            type="done",
            model=api_model,
            provider=self.id,
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=prompt_t + comp_t,
        )


class OllamaAdapter(OpenAICompatibleAdapter):
    """Ollama local inference adapter using OpenAI-compatible /v1 endpoints + native /api/tags health check."""

    def __init__(self) -> None:
        super().__init__("ollama")
        self._cached_live: tuple[float, bool] | None = None

    def _base_url(self) -> str:
        # Root server URL for Ollama (e.g. http://127.0.0.1:11434)
        return (os.getenv("OLLAMA_BASE_URL") or self._default_base_url).strip().rstrip("/")

    def _chat_endpoint(self) -> str:
        return f"{self._base_url()}/v1/chat/completions"

    def _embed_endpoint(self) -> str:
        return f"{self._base_url()}/v1/embeddings"

    def _probe_ollama(self) -> tuple[bool, float | None, list[str], str | None]:
        started = time.perf_counter()
        try:
            with httpx.Client(timeout=2.0, trust_env=False) as client:
                res = client.get(f"{self._base_url()}/api/tags")
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            if res.status_code != 200:
                return False, latency_ms, [], f"Ollama HTTP {res.status_code}"
            tags = [m.get("name", "") for m in (res.json().get("models") or []) if m.get("name")]
            return True, latency_ms, tags, None
        except Exception as exc:
            return False, round((time.perf_counter() - started) * 1000, 2), [], str(exc)

    def is_available(self, check_live: bool = False) -> bool:
        if os.getenv("OLLAMA_DISABLED", "").lower() in ("1", "true"):
            return False
        if not check_live and os.getenv("OLLAMA_ENABLED", "").lower() in ("1", "true"):
            return True
        now = time.monotonic()
        if not check_live and self._cached_live and (now - self._cached_live[0]) < 15.0:
            return self._cached_live[1]
        ok, _, _, _ = self._probe_ollama()
        self._cached_live = (now, ok)
        return ok

    def health_check(self, check_live: bool = False) -> ProviderHealth:
        configured = bool(self._base_url()) and os.getenv("OLLAMA_DISABLED", "").lower() not in ("1", "true")
        if not configured:
            return ProviderHealth(
                id=self.id,
                name=self.name,
                configured=False,
                available=False,
                status="unconfigured",
                base_url=self._base_url(),
                models=[],
                error="Disabled via OLLAMA_DISABLED",
            )
        ok, latency_ms, live_tags, err = self._probe_ollama()
        self._cached_live = (time.monotonic(), ok)
        return ProviderHealth(
            id=self.id,
            name=self.name,
            configured=True,
            available=ok,
            status="healthy" if ok else "unavailable",
            base_url=self._base_url(),
            models=live_tags or [m.id for m in list_models() if m.provider == self.id],
            latency_ms=latency_ms,
            error=err,
        )


def create_provider_adapters() -> dict[str, BaseLLMProvider]:
    return {
        "gemini": GeminiAdapter(),
        "openai": OpenAICompatibleAdapter("openai"),
        "anthropic": AnthropicAdapter(),
        "grok": OpenAICompatibleAdapter("grok"),
        "deepseek": OpenAICompatibleAdapter("deepseek"),
        "ollama": OllamaAdapter(),
    }
