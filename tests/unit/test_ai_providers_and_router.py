"""Milestone 2 tests: verify external AI providers are removed and Local Model Engine interface is clean."""

from __future__ import annotations

import importlib.util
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

from providers.adapters import NexusLocalAdapter  # noqa: E402
from providers.base import ChatRequestPayload, ProviderError  # noqa: E402
from providers.client import LLMGateway  # noqa: E402
from providers.registry import PROVIDER_SPECS, get_configured_priority  # noqa: E402


class TestMilestone2ExternalProviderRemoval(unittest.TestCase):
    def test_only_nexus_local_provider_registered(self) -> None:
        self.assertEqual(list(PROVIDER_SPECS.keys()), ["nexus-local"])
        self.assertEqual(get_configured_priority(), ["nexus-local"])
        self.assertFalse(PROVIDER_SPECS["nexus-local"].requires_api_key)

    def test_local_engine_stub_returns_honest_unavailable_status(self) -> None:
        adapter = NexusLocalAdapter()
        self.assertFalse(adapter.is_available())
        health = adapter.health_check()
        self.assertEqual(health.id, "nexus-local")
        self.assertFalse(health.available)
        self.assertEqual(health.status, "unavailable")
        self.assertEqual(health.last_error_category, "local_model_not_available")
        self.assertIn("LOCAL_MODEL_NOT_AVAILABLE", health.error or "")

    def test_gateway_raises_local_model_not_available_without_fake_response(self) -> None:
        gw = LLMGateway()
        self.assertEqual(gw.available_providers(), set())
        with self.assertRaises(ProviderError) as ctx:
            gw.chat(ChatRequestPayload(messages=[{"role": "user", "content": "hello"}]))
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertIn("LOCAL_MODEL_NOT_AVAILABLE", ctx.exception.message)

    def test_docker_compose_has_no_external_ai_keys(self) -> None:
        compose = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
        for key in ("GOOGLE_AI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "XAI_API_KEY", "DEEPSEEK_API_KEY", "COHERE_API_KEY", "OLLAMA_ENABLED"):
            self.assertNotIn(key, compose)
        self.assertIn("NEXUS_LOCAL_MODELS_DIR", compose)

    def test_agent_llm_client_uses_central_router(self) -> None:
        spec = importlib.util.spec_from_file_location(
            "nexus_agents_shared_llm_client",
            REPO_ROOT / "agents" / "shared" / "llm_client.py",
        )
        assert spec and spec.loader
        llm_client = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(llm_client)

        with patch.object(llm_client, "complete") as mock_complete:
            mock_complete.return_value = MagicMock(content="local output", total_tokens=10)
            text, tokens = llm_client.simple("Test local", system="Planner")
        self.assertEqual(text, "local output")
        self.assertEqual(tokens, 10)
        mock_complete.assert_called_once()


if __name__ == "__main__":
    unittest.main()
