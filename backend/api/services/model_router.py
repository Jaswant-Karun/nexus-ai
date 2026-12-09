from __future__ import annotations

import json
import os
from dataclasses import dataclass
from urllib import error, request

from fastapi import HTTPException

from schemas.model import ModelRequest, ModelResponse


_LOCAL_OPENER = request.build_opener(request.ProxyHandler({}))


@dataclass(frozen=True)
class ProviderConfig:
	name: str
	base_url: str
	api_key: str
	default_model: str


def _is_local_url(url: str) -> bool:
	lowered = url.lower()
	return "://localhost" in lowered or "://127.0.0.1" in lowered


def _urlopen(req: request.Request, timeout: int = 60):
	if _is_local_url(req.full_url):
		return _LOCAL_OPENER.open(req, timeout=timeout)
	return request.urlopen(req, timeout=timeout)


class OpenAICompatibleProvider:
	def __init__(self, config: ProviderConfig) -> None:
		self.config = config

	def complete(self, payload: ModelRequest) -> ModelResponse:
		model = payload.model or self.config.default_model
		body = json.dumps({
			"model": model,
			"messages": [message.model_dump() for message in payload.messages],
			"temperature": payload.temperature,
			"max_tokens": payload.max_tokens,
		}).encode("utf-8")
		headers = {"Content-Type": "application/json"}
		if self.config.api_key:
			headers["Authorization"] = f"Bearer {self.config.api_key}"
		req = request.Request(
			f"{self.config.base_url.rstrip('/')}/chat/completions",
			data=body,
			headers=headers,
			method="POST",
		)
		try:
			with _urlopen(req, timeout=60) as response:
				result = json.loads(response.read().decode("utf-8"))
		except error.HTTPError as exc:
			detail = exc.read().decode("utf-8", errors="replace")
			raise HTTPException(status_code=502, detail=f"{self.config.name} provider error: {detail[:500]}") from exc
		except (error.URLError, TimeoutError) as exc:
			raise HTTPException(status_code=504, detail=f"{self.config.name} provider timed out or is unavailable") from exc

		choices = result.get("choices") or []
		content = choices[0].get("message", {}).get("content") if choices else None
		if not isinstance(content, str) or not content:
			raise HTTPException(status_code=502, detail="Model provider returned no assistant content")
		usage = result.get("usage") or {}
		return ModelResponse(
			model=result.get("model", model),
			provider=self.config.name,
			content=content,
			input_tokens=usage.get("prompt_tokens"),
			output_tokens=usage.get("completion_tokens"),
			total_tokens=usage.get("total_tokens"),
		)


class GeminiProvider:
	def __init__(self, api_key: str, default_model: str = "gemini-2.5-flash") -> None:
		self.name = "gemini"
		self.api_key = api_key
		self.default_model = default_model

	def complete(self, payload: ModelRequest) -> ModelResponse:
		model = (payload.model or self.default_model).replace("models/", "")
		if not model.startswith("gemini"):
			model = self.default_model
		system_parts: list[str] = []
		contents: list[dict] = []
		for message in payload.messages:
			if message.role == "system":
				system_parts.append(message.content)
			elif message.role == "assistant":
				contents.append({"role": "model", "parts": [{"text": message.content}]})
			else:
				contents.append({"role": "user", "parts": [{"text": message.content}]})
		if not contents:
			contents = [{"role": "user", "parts": [{"text": "Hello"}]}]

		body_dict: dict = {
			"contents": contents,
			"generationConfig": {
				"temperature": min(payload.temperature, 1.0),
				"maxOutputTokens": payload.max_tokens,
			},
		}
		if system_parts:
			body_dict["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}

		url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={self.api_key}"
		req = request.Request(
			url,
			data=json.dumps(body_dict).encode("utf-8"),
			headers={"Content-Type": "application/json"},
			method="POST",
		)
		try:
			with _urlopen(req, timeout=45) as response:
				result = json.loads(response.read().decode("utf-8"))
		except error.HTTPError as exc:
			detail = exc.read().decode("utf-8", errors="replace")
			raise HTTPException(status_code=502, detail=f"gemini provider error: {detail[:500]}") from exc
		except (error.URLError, TimeoutError) as exc:
			raise HTTPException(status_code=504, detail="gemini provider timed out or is unavailable") from exc

		candidates = result.get("candidates") or []
		parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
		content = "".join(p.get("text", "") for p in parts if isinstance(p, dict)).strip()
		if not content:
			raise HTTPException(status_code=502, detail="Gemini provider returned no assistant content")
		usage = result.get("usageMetadata") or {}
		return ModelResponse(
			model=model,
			provider="gemini",
			content=content,
			input_tokens=usage.get("promptTokenCount"),
			output_tokens=usage.get("candidatesTokenCount"),
			total_tokens=usage.get("totalTokenCount"),
		)


class AnthropicProvider:
	def __init__(self, api_key: str, default_model: str = "claude-3-5-sonnet-20241022") -> None:
		self.name = "anthropic"
		self.api_key = api_key
		self.default_model = default_model

	def complete(self, payload: ModelRequest) -> ModelResponse:
		model = payload.model or self.default_model
		if not model.startswith("claude"):
			model = self.default_model
		system_text = "\n\n".join(m.content for m in payload.messages if m.role == "system")
		messages = [
			{"role": "assistant" if m.role == "assistant" else "user", "content": m.content}
			for m in payload.messages
			if m.role != "system"
		]
		if not messages:
			messages = [{"role": "user", "content": "Hello"}]
		body_dict: dict = {
			"model": model,
			"max_tokens": payload.max_tokens,
			"temperature": min(payload.temperature, 1.0),
			"messages": messages,
		}
		if system_text:
			body_dict["system"] = system_text

		req = request.Request(
			"https://api.anthropic.com/v1/messages",
			data=json.dumps(body_dict).encode("utf-8"),
			headers={
				"x-api-key": self.api_key,
				"anthropic-version": "2023-06-01",
				"Content-Type": "application/json",
			},
			method="POST",
		)
		try:
			with _urlopen(req, timeout=45) as response:
				result = json.loads(response.read().decode("utf-8"))
		except error.HTTPError as exc:
			detail = exc.read().decode("utf-8", errors="replace")
			raise HTTPException(status_code=502, detail=f"anthropic provider error: {detail[:500]}") from exc
		except (error.URLError, TimeoutError) as exc:
			raise HTTPException(status_code=504, detail="anthropic provider timed out or is unavailable") from exc

		blocks = result.get("content") or []
		content = "".join(b.get("text", "") for b in blocks if isinstance(b, dict)).strip()
		if not content:
			raise HTTPException(status_code=502, detail="Anthropic provider returned no assistant content")
		usage = result.get("usage") or {}
		in_tok = usage.get("input_tokens")
		out_tok = usage.get("output_tokens")
		total = (in_tok + out_tok) if (in_tok is not None and out_tok is not None) else None
		return ModelResponse(
			model=result.get("model", model),
			provider="anthropic",
			content=content,
			input_tokens=in_tok,
			output_tokens=out_tok,
			total_tokens=total,
		)


def configured_provider() -> OpenAICompatibleProvider | GeminiProvider | AnthropicProvider:
	provider = os.getenv("MODEL_PROVIDER", "openai-compatible")
	supported = {"openai-compatible", "openai", "groq", "deepseek", "xai", "ollama", "gemini", "anthropic"}
	if provider not in supported:
		raise HTTPException(status_code=500, detail=f"Unsupported model provider: {provider}")

	if provider == "gemini":
		api_key = os.getenv("GOOGLE_AI_API_KEY", "").strip()
		if not api_key:
			raise HTTPException(status_code=503, detail="GOOGLE_AI_API_KEY is not configured")
		return GeminiProvider(api_key=api_key, default_model=os.getenv("GEMINI_MODEL_FLASH", "gemini-2.5-flash"))

	if provider == "anthropic":
		api_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
		if not api_key:
			raise HTTPException(status_code=503, detail="ANTHROPIC_API_KEY is not configured")
		return AnthropicProvider(api_key=api_key, default_model=os.getenv("ANTHROPIC_MODEL_SONNET", "claude-3-5-sonnet-20241022"))

	if provider == "groq":
		api_key = os.getenv("GROQ_API_KEY") or os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY", "")
		base_url = os.getenv("MODEL_BASE_URL", "https://api.groq.com/openai/v1")
		default_model = os.getenv("MODEL_NAME", "llama-3.3-70b-versatile")
	elif provider == "deepseek":
		api_key = os.getenv("DEEPSEEK_API_KEY") or os.getenv("LLM_API_KEY", "")
		base_url = os.getenv("MODEL_BASE_URL", "https://api.deepseek.com/v1")
		default_model = os.getenv("DEEPSEEK_MODEL_CHAT", "deepseek-chat")
	elif provider == "xai":
		api_key = os.getenv("XAI_API_KEY") or os.getenv("LLM_API_KEY", "")
		base_url = os.getenv("MODEL_BASE_URL", "https://api.x.ai/v1")
		default_model = os.getenv("XAI_MODEL_GROK", "grok-4")
	elif provider == "ollama":
		api_key = ""
		base_url = os.getenv("MODEL_BASE_URL", os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/") + "/v1")
		default_model = os.getenv("OLLAMA_MODEL", "llama3.2")
	else:
		api_key = os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY", "")
		base_url = os.getenv("MODEL_BASE_URL", "https://api.openai.com/v1")
		default_model = os.getenv("MODEL_NAME", "gpt-4o-mini")

	if provider != "ollama" and not api_key.strip():
		raise HTTPException(status_code=503, detail="No model provider API key is configured")
	return OpenAICompatibleProvider(ProviderConfig(
		name=provider,
		base_url=base_url,
		api_key=api_key.strip(),
		default_model=default_model,
	))


def available_providers() -> list[tuple[str, OpenAICompatibleProvider | GeminiProvider | AnthropicProvider]]:
	providers: list[tuple[str, OpenAICompatibleProvider | GeminiProvider | AnthropicProvider]] = []
	if os.getenv("GOOGLE_AI_API_KEY", "").strip():
		providers.append(("gemini", GeminiProvider(
			api_key=os.getenv("GOOGLE_AI_API_KEY", "").strip(),
			default_model=os.getenv("GEMINI_MODEL_FLASH", "gemini-2.5-flash"),
		)))
	if os.getenv("ANTHROPIC_API_KEY", "").strip():
		providers.append(("anthropic", AnthropicProvider(
			api_key=os.getenv("ANTHROPIC_API_KEY", "").strip(),
			default_model=os.getenv("ANTHROPIC_MODEL_SONNET", "claude-3-5-sonnet-20241022"),
		)))
	openai_key = (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or "").strip()
	if openai_key:
		providers.append(("openai-compatible", OpenAICompatibleProvider(ProviderConfig(
			name="openai-compatible",
			base_url=os.getenv("MODEL_BASE_URL", "https://api.openai.com/v1"),
			api_key=openai_key,
			default_model=os.getenv("MODEL_NAME", "gpt-4o-mini"),
		))))
	if os.getenv("DEEPSEEK_API_KEY", "").strip():
		providers.append(("deepseek", OpenAICompatibleProvider(ProviderConfig(
			name="deepseek",
			base_url="https://api.deepseek.com/v1",
			api_key=os.getenv("DEEPSEEK_API_KEY", "").strip(),
			default_model=os.getenv("DEEPSEEK_MODEL_CHAT", "deepseek-chat"),
		))))
	if os.getenv("XAI_API_KEY", "").strip():
		providers.append(("xai", OpenAICompatibleProvider(ProviderConfig(
			name="xai",
			base_url="https://api.x.ai/v1",
			api_key=os.getenv("XAI_API_KEY", "").strip(),
			default_model=os.getenv("XAI_MODEL_GROK", "grok-4"),
		))))
	return providers


def list_models() -> list[dict[str, str]]:
	catalog = [
		{
			"id": os.getenv("GEMINI_MODEL_FLASH", "gemini-2.5-flash"),
			"name": "Gemini 2.5 Flash",
			"provider": "gemini",
			"status": "ONLINE" if os.getenv("GOOGLE_AI_API_KEY", "").strip() else "UNCONFIGURED",
		},
		{
			"id": os.getenv("ANTHROPIC_MODEL_SONNET", "claude-3-5-sonnet-20241022"),
			"name": "Claude 3.5 Sonnet",
			"provider": "anthropic",
			"status": "ONLINE" if os.getenv("ANTHROPIC_API_KEY", "").strip() else "UNCONFIGURED",
		},
		{
			"id": os.getenv("MODEL_NAME", "gpt-4o-mini"),
			"name": "OpenAI GPT-4o mini",
			"provider": "openai-compatible",
			"status": "ONLINE" if (os.getenv("LLM_API_KEY") or os.getenv("OPENAI_API_KEY") or "").strip() else "UNCONFIGURED",
		},
		{
			"id": os.getenv("DEEPSEEK_MODEL_CHAT", "deepseek-chat"),
			"name": "DeepSeek Chat",
			"provider": "deepseek",
			"status": "ONLINE" if os.getenv("DEEPSEEK_API_KEY", "").strip() else "UNCONFIGURED",
		},
		{
			"id": os.getenv("OLLAMA_MODEL", "llama3.2"),
			"name": "Ollama Local (Llama 3.2)",
			"provider": "ollama",
			"status": "LOCAL",
		},
	]
	return catalog


def complete_with_fallback(payload: ModelRequest) -> ModelResponse:
	candidates = available_providers()
	if not candidates:
		return configured_provider().complete(payload)

	last_exc: HTTPException | None = None
	for _, provider in candidates:
		try:
			return provider.complete(payload)
		except HTTPException as exc:
			last_exc = exc
			continue

	if last_exc is not None:
		raise last_exc
	raise HTTPException(status_code=503, detail="No AI model providers succeeded")


def complete_model_request(payload: ModelRequest) -> ModelResponse:
	if os.getenv("MODEL_PROVIDER"):
		return configured_provider().complete(payload)
	return complete_with_fallback(payload)