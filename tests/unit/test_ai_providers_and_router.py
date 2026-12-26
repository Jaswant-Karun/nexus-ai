"""Tests for NEXUS AI provider registry, Gemini adapter, model router, fallback, and Docker env propagation."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

REPO_ROOT = Path(__file__).resolve().parents[2]
AI_SERVICE_DIR = REPO_ROOT / "backend" / "ai-service"
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.append(str(AI_SERVICE_DIR))

from providers.adapters import GeminiAdapter, OllamaAdapter  # noqa: E402
from providers.base import ChatRequestPayload, ProviderError  # noqa: E402
from providers.client import LLMGateway  # noqa: E402


class TestAIProvidersAndRouter(unittest.TestCase):
    def setUp(self) -> None:
        self._env_backup = dict(os.environ)
        for key in (
            "GOOGLE_AI_API_KEY",
            "GOOGLE_AI_MODEL",
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "XAI_API_KEY",
            "DEEPSEEK_API_KEY",
            "OLLAMA_ENABLED",
        ):
            os.environ.pop(key, None)

    def tearDown(self) -> None:
        os.environ.clear()
        os.environ.update(self._env_backup)

    def test_missing_all_provider_credentials(self) -> None:
        os.environ["OLLAMA_DISABLED"] = "true"
        gw = LLMGateway()
        self.assertEqual(gw.available_providers(), set())
        with self.assertRaises(ProviderError) as ctx:
            gw.chat(ChatRequestPayload(messages=[{"role": "user", "content": "hello"}]))
        self.assertEqual(ctx.exception.status_code, 503)

    def test_valid_gemini_credentials_uses_header_and_normalizes(self) -> None:
        os.environ["GOOGLE_AI_API_KEY"] = "test-gemini-key-123"
        os.environ["GOOGLE_AI_MODEL"] = "gemini-2.5-flash"
        adapter = GeminiAdapter()

        fake_resp = MagicMock()
        fake_resp.status_code = 200
        fake_resp.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": "Structured plan"}]}, "finishReason": "STOP"}],
            "usageMetadata": {"promptTokenCount": 12, "candidatesTokenCount": 8, "totalTokenCount": 20},
        }
        fake_client = MagicMock()
        fake_client.__enter__.return_value = fake_client
        fake_client.post.return_value = fake_resp

        with patch("providers.adapters._build_client", return_value=fake_client):
            res = adapter.chat(ChatRequestPayload(messages=[{"role": "user", "content": "hi"}]), "gemini-2.5-flash")

        self.assertEqual(res.content, "Structured plan")
        self.assertEqual(res.provider, "gemini")
        self.assertEqual(res.total_tokens, 20)
        call_kwargs = fake_client.post.call_args.kwargs
        self.assertNotIn("params", call_kwargs)
        self.assertEqual(call_kwargs["headers"]["x-goog-api-key"], "test-gemini-key-123")

    def test_invalid_gemini_credentials_live_health_check(self) -> None:
        os.environ["GOOGLE_AI_API_KEY"] = "invalid-key-secret"
        adapter = GeminiAdapter()

        fake_resp = MagicMock()
        fake_resp.status_code = 403
        fake_resp.json.return_value = {"error": {"message": "API key not valid."}}
        fake_client = MagicMock()
        fake_client.__enter__.return_value = fake_client
        fake_client.get.return_value = fake_resp

        with patch("providers.adapters._build_client", return_value=fake_client):
            health = adapter.health_check(check_live=True)

        self.assertTrue(health.configured)
        self.assertFalse(health.available)
        self.assertFalse(health.reachable)
        self.assertEqual(health.status, "unavailable")
        self.assertEqual(health.last_error_category, "auth_error")
        self.assertNotIn("invalid-key-secret", health.error or "")

    def test_provider_timeout_and_rate_limit_fallback(self) -> None:
        os.environ["GOOGLE_AI_API_KEY"] = "test-gemini-key"
        os.environ["OPENAI_API_KEY"] = "test-openai-key"
        os.environ["OLLAMA_DISABLED"] = "true"
        gw = LLMGateway()

        gemini_adapter = gw.get_adapter("gemini")
        openai_adapter = gw.get_adapter("openai")

        with patch.object(
            gemini_adapter,
            "chat",
            side_effect=ProviderError(429, "Quota exceeded", provider="gemini", model="gemini-2.5-flash", reason="rate_limit"),
        ), patch.object(
            openai_adapter,
            "chat",
            return_value=MagicMock(
                content="Fallback response",
                model="gpt-4o",
                provider="openai",
                api_model="gpt-4o",
                prompt_tokens=10,
                completion_tokens=5,
                total_tokens=15,
                cost_usd=0.0,
                latency_ms=12.0,
                fell_back=False,
                finish_reason="stop",
                parsed_json=None,
            ),
        ):
            res = gw.chat(ChatRequestPayload(messages=[{"role": "user", "content": "plan"}]))
        self.assertEqual(res.provider, "openai")
        self.assertTrue(res.fell_back)

    def test_ollama_unavailable_does_not_crash(self) -> None:
        os.environ["OLLAMA_ENABLED"] = "true"
        os.environ["OLLAMA_BASE_URL"] = "http://127.0.0.1:19999"
        adapter = OllamaAdapter()
        self.assertFalse(adapter.is_available(check_live=True))

    def test_docker_compose_forwards_gemini_env(self) -> None:
        compose = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("GOOGLE_AI_API_KEY=${GOOGLE_AI_API_KEY:-}", compose)
        self.assertIn("GOOGLE_AI_MODEL=${GOOGLE_AI_MODEL:-gemini-2.5-flash}", compose)
        self.assertIn("AI_PROVIDER_PRIORITY=${AI_PROVIDER_PRIORITY:-", compose)

    def test_agent_llm_client_uses_central_router(self) -> None:
        import importlib.util

        os.environ["GOOGLE_AI_API_KEY"] = "test-gemini-key"
        spec = importlib.util.spec_from_file_location(
            "nexus_agents_shared_llm_client",
            REPO_ROOT / "agents" / "shared" / "llm_client.py",
        )
        assert spec and spec.loader
        llm_client = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(llm_client)

        with patch.object(llm_client, "complete") as mock_complete:
            mock_complete.return_value = MagicMock(content="agent output", total_tokens=42)
            text, tokens = llm_client.simple("Analyze clinic scheduling", system="You are Planner")
        self.assertEqual(text, "agent output")
        self.assertEqual(tokens, 42)
        mock_complete.assert_called_once()


if __name__ == "__main__":
    unittest.main()
