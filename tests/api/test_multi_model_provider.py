from __future__ import annotations

import importlib
import json
import os
import sys
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

ROOT = Path(__file__).parents[2]
AI_SVC_ROOT = str(ROOT / "backend" / "ai-service")
CONFLICTING_ROOTS = {
    str(ROOT / "backend" / "api"),
    str(ROOT / "backend" / "gateway"),
}
_COLLIDING_PREFIXES = (
    "main",
    "config",
    "dependencies",
    "exceptions",
    "logging_config",
    "routers",
    "schemas",
    "services",
    "providers",
    "planner",
    "prompt_builder",
    "reasoning",
    "summarizer",
)


def _clean_env(**overrides: str) -> dict[str, str]:
    base = {
        "GOOGLE_AI_API_KEY": "",
        "OPENAI_API_KEY": "",
        "ANTHROPIC_API_KEY": "",
        "XAI_API_KEY": "",
        "DEEPSEEK_API_KEY": "",
        "OLLAMA_ENABLED": "false",
        "OLLAMA_DISABLED": "true",
        "AI_PRIMARY_PROVIDER": "gemini",
        "AI_FALLBACK_PROVIDERS": "anthropic,openai,deepseek,grok,ollama",
        "AI_MAX_RETRIES": "1",
    }
    base.update(overrides)
    return base


class MultiModelProviderPythonTests(unittest.TestCase):
    _saved_sys_path: list[str]
    _saved_modules: dict[str, Any]
    _ai_modules: dict[str, Any]

    @classmethod
    def setUpClass(cls) -> None:
        cls._saved_sys_path = list(sys.path)
        cls._saved_modules = {}
        for mod_name in list(sys.modules.keys()):
            if any(mod_name == p or mod_name.startswith(f"{p}.") for p in _COLLIDING_PREFIXES):
                cls._saved_modules[mod_name] = sys.modules.pop(mod_name)

        sys.path = [AI_SVC_ROOT] + [
            p for p in sys.path if p != AI_SVC_ROOT and p not in CONFLICTING_ROOTS
        ]
        importlib.invalidate_caches()

        import main as ai_main
        from providers.base import ProviderError
        from providers.client import (
            complete,
            complete_json,
            embed_texts,
            stream_complete,
        )
        from providers.usage import get_usage_tracker
        from schemas.planner import PlanRequest
        from schemas.prompt_builder import OptimizePromptRequest
        from schemas.reasoning import ReasoningRequest
        from schemas.summarizer import SummarizeRequest

        cls.app = ai_main.app
        cls.ProviderError = ProviderError
        cls.complete = staticmethod(complete)
        cls.complete_json = staticmethod(complete_json)
        cls.embed_texts = staticmethod(embed_texts)
        cls.stream_complete = staticmethod(stream_complete)
        cls.get_usage_tracker = staticmethod(get_usage_tracker)
        cls.PlanRequest = PlanRequest
        cls.OptimizePromptRequest = OptimizePromptRequest
        cls.ReasoningRequest = ReasoningRequest
        cls.SummarizeRequest = SummarizeRequest

        cls._ai_modules = {}
        for mod_name in list(sys.modules.keys()):
            if any(mod_name == p or mod_name.startswith(f"{p}.") for p in _COLLIDING_PREFIXES):
                cls._ai_modules[mod_name] = sys.modules[mod_name]

    @classmethod
    def tearDownClass(cls) -> None:
        for mod_name in list(sys.modules.keys()):
            if any(mod_name == p or mod_name.startswith(f"{p}.") for p in _COLLIDING_PREFIXES):
                sys.modules.pop(mod_name, None)
        sys.modules.update(cls._saved_modules)
        sys.path = cls._saved_sys_path
        importlib.invalidate_caches()

    def setUp(self) -> None:
        sys.path = [AI_SVC_ROOT] + [
            p for p in sys.path if p != AI_SVC_ROOT and p not in CONFLICTING_ROOTS
        ]
        sys.modules.update(self._ai_modules)
        self._client = TestClient(self.app)

    def test_missing_credentials_raises_503(self) -> None:
        with patch.dict(os.environ, _clean_env(), clear=False):
            with self.assertRaises(self.ProviderError) as ctx:
                self.complete([{"role": "user", "content": "Hello"}], model="auto")
            self.assertEqual(ctx.exception.status_code, 503)
            self.assertEqual(ctx.exception.reason, "missing_credentials")

    def test_invalid_model_raises_400(self) -> None:
        with patch.dict(os.environ, _clean_env(GOOGLE_AI_API_KEY="gem-secret-test"), clear=False):
            with self.assertRaises(self.ProviderError) as ctx:
                self.complete([{"role": "user", "content": "Hello"}], model="does-not-exist-9000")
            self.assertEqual(ctx.exception.status_code, 400)
            self.assertEqual(ctx.exception.reason, "invalid_model")

    def test_gemini_only_configuration_and_modules(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if ":batchEmbedContents" in url:
                return httpx.Response(200, json={"embeddings": [{"values": [0.1, 0.2, 0.3, 0.4]}]})
            if ":streamGenerateContent" in url:
                sse_body = (
                    'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n'
                    'data: {"candidates":[{"content":{"parts":[{"text":"Gemini!"}],"role":"model"},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":4,"totalTokenCount":16}}\n\n'
                )
                return httpx.Response(200, text=sse_body, headers={"content-type": "text/event-stream"})
            if "generativelanguage.googleapis.com" in url:
                payload = json.loads(request.content.decode("utf-8"))
                want_json = payload.get("generationConfig", {}).get("responseMimeType") == "application/json"
                if want_json:
                    text = json.dumps({
                        "strategy": "Modular agricultural IoT plan",
                        "reasoning": "Sensor feedback lowers water usage",
                        "subtasks": [
                            {
                                "id": "t1",
                                "title": "Soil sensors",
                                "description": "Deploy moisture probes",
                                "priority": "high",
                                "depends_on": [],
                                "agent_role": "researcher",
                                "estimated_tokens": 500,
                                "tools_required": ["web_search"],
                            }
                        ],
                        "execution_order": ["t1"],
                        "optimized_prompt": "Be precise: smart irrigation.",
                        "improvements": ["Added clarity"],
                    })
                else:
                    text = "Gemini response content"
                return httpx.Response(
                    200,
                    json={
                        "candidates": [
                            {"content": {"parts": [{"text": text}]}, "finishReason": "STOP"}
                        ],
                        "usageMetadata": {
                            "promptTokenCount": 20,
                            "candidatesTokenCount": 15,
                            "totalTokenCount": 35,
                        },
                    },
                )
            return httpx.Response(500, json={"error": "unexpected url"})

        mock_client_factory = lambda timeout_s=45.0: httpx.Client(transport=httpx.MockTransport(handler))
        env = _clean_env(GOOGLE_AI_API_KEY="gem-secret-only-123")

        with patch.dict(os.environ, env, clear=False), patch(
            "providers.adapters._build_client", side_effect=mock_client_factory
        ):
            res = self.complete([{"role": "user", "content": "Hi"}], model="auto")
            self.assertEqual(res.provider, "gemini")
            self.assertEqual(res.content, "Gemini response content")
            self.assertEqual(res.total_tokens, 35)
            self.assertFalse(res.fell_back)

            parsed, json_res = self.complete_json(
                [{"role": "user", "content": "Return JSON"}],
                model="gemini-2.5-pro",
            )
            self.assertEqual(json_res.provider, "gemini")
            self.assertIn("subtasks", parsed)

            stream_deltas = [
                c.content
                for c in self.stream_complete([{"role": "user", "content": "stream"}], model="auto")
                if c.type == "delta" and c.content
            ]
            self.assertEqual("".join(stream_deltas), "Hello Gemini!")

            emb = self.embed_texts(["soil sensor"], model="auto")
            self.assertEqual(emb.provider, "gemini")
            self.assertEqual(emb.dimensions, 4)

            from planner.task_planner import create_plan
            from prompt_builder.builder import optimize_prompt
            from reasoning.engine import reason
            from summarizer.summarize import summarize

            plan_res = create_plan(self.PlanRequest(goal="Low-cost smart irrigation", model="auto"))
            self.assertGreaterEqual(len(plan_res.plan.subtasks), 1)
            opt = optimize_prompt(
                self.OptimizePromptRequest(
                    prompt="help farmers",
                    task="agri",
                    optimize_for="accuracy",
                    target_model="auto",
                )
            )
            self.assertIn("smart irrigation", opt.optimized_prompt.lower())
            reasoning_res = reason(self.ReasoningRequest(question="Evaluate drip irrigation viability", model="auto"))
            self.assertEqual(reasoning_res.final_answer, "Gemini response content")
            summ = summarize(self.SummarizeRequest(text="Long document about moisture sensors. " * 5, model="auto"))
            self.assertEqual(summ.summary, "Gemini response content")

    def test_openai_only_configuration(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if url.endswith("/embeddings"):
                return httpx.Response(
                    200,
                    json={"data": [{"embedding": [0.5, 0.6, 0.7]}], "usage": {"total_tokens": 9}},
                )
            if url.endswith("/chat/completions"):
                return httpx.Response(
                    200,
                    json={
                        "choices": [{"message": {"content": "OpenAI response"}, "finish_reason": "stop"}],
                        "usage": {"prompt_tokens": 11, "completion_tokens": 7, "total_tokens": 18},
                    },
                )
            return httpx.Response(404, json={"error": "not found"})

        env = _clean_env(OPENAI_API_KEY="sk-openai-only-secret")
        with patch.dict(os.environ, env, clear=False), patch(
            "providers.adapters._build_client",
            side_effect=lambda timeout_s=45.0: httpx.Client(transport=httpx.MockTransport(handler)),
        ):
            res = self.complete([{"role": "user", "content": "Hello"}], model="auto")
            self.assertEqual(res.provider, "openai")
            self.assertEqual(res.content, "OpenAI response")
            emb = self.embed_texts(["hello"], model="auto")
            self.assertEqual(emb.provider, "openai")
            self.assertEqual(emb.dimensions, 3)

    def test_multi_provider_fallback_on_rate_limit_and_timeout(self) -> None:
        calls: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            url = str(request.url)
            if "generativelanguage.googleapis.com" in url:
                calls.append("gemini")
                return httpx.Response(429, json={"error": {"message": "Rate limit exceeded"}})
            if "api.anthropic.com" in url:
                calls.append("anthropic")
                raise httpx.ReadTimeout("anthropic timed out", request=request)
            if "api.openai.com" in url:
                calls.append("openai")
                return httpx.Response(
                    200,
                    json={
                        "choices": [{"message": {"content": "Fallback OpenAI succeeded"}, "finish_reason": "stop"}],
                        "usage": {"prompt_tokens": 10, "completion_tokens": 8, "total_tokens": 18},
                    },
                )
            return httpx.Response(500, json={"error": "unexpected"})

        env = _clean_env(
            GOOGLE_AI_API_KEY="gem-key-1",
            ANTHROPIC_API_KEY="ant-key-2",
            OPENAI_API_KEY="sk-key-3",
            AI_PRIMARY_PROVIDER="gemini",
            AI_FALLBACK_PROVIDERS="anthropic,openai",
        )
        with patch.dict(os.environ, env, clear=False), patch(
            "providers.adapters._build_client",
            side_effect=lambda timeout_s=45.0: httpx.Client(transport=httpx.MockTransport(handler)),
        ):
            res = self.complete([{"role": "user", "content": "Test fallback"}], model="auto")
            self.assertEqual(res.provider, "openai")
            self.assertTrue(res.fell_back)
            self.assertIn("gemini", calls)
            self.assertIn("anthropic", calls)
            self.assertEqual(calls[-1], "openai")

            usage = self.get_usage_tracker().get_summary()
            self.assertGreaterEqual(usage["totals"]["requests"], 1)

    def test_timeout_without_fallback_returns_408(self) -> None:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ReadTimeout("socket read timeout", request=request)

        env = _clean_env(OPENAI_API_KEY="sk-only-timeout", AI_PRIMARY_PROVIDER="openai")
        with patch.dict(os.environ, env, clear=False), patch(
            "providers.adapters._build_client",
            side_effect=lambda timeout_s=45.0: httpx.Client(transport=httpx.MockTransport(handler)),
        ):
            with self.assertRaises(self.ProviderError) as ctx:
                self.complete([{"role": "user", "content": "Hi"}], model="gpt-4o", timeout_s=1.0)
            self.assertEqual(ctx.exception.status_code, 408)
            self.assertEqual(ctx.exception.reason, "timeout")

    def test_health_and_registry_endpoints_never_expose_api_keys(self) -> None:
        secret = "AIzaSySuperSecretValueShouldNeverAppear999"
        env = _clean_env(GOOGLE_AI_API_KEY=secret, OPENAI_API_KEY="sk-another-secret-888")
        with patch.dict(os.environ, env, clear=False):
            health_res = self._client.get("/api/v1/models/health?live=false")
            self.assertEqual(health_res.status_code, 200)
            raw_health = health_res.text
            self.assertNotIn(secret, raw_health)
            self.assertNotIn("sk-another-secret-888", raw_health)
            body = health_res.json()
            self.assertEqual(body["status"], "healthy")

            models_res = self._client.get("/api/v1/models")
            self.assertEqual(models_res.status_code, 200)
            self.assertNotIn(secret, models_res.text)
            ollama = next(p for p in models_res.json()["providers"] if p["id"] == "ollama")
            self.assertFalse(ollama["available"])


if __name__ == "__main__":
    unittest.main()
