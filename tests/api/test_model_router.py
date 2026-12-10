from __future__ import annotations

import unittest
from unittest.mock import patch

from _isolation import API_ROOT, activate_service_root


class ModelRouterTests(unittest.TestCase):
    def setUp(self) -> None:
        self._restore = activate_service_root(API_ROOT)

    def tearDown(self) -> None:
        self._restore()

    def test_provider_requires_credentials(self) -> None:
        from services.model_router import configured_provider

        with patch.dict(
            "os.environ",
            {"MODEL_PROVIDER": "openai-compatible", "LLM_API_KEY": "", "OPENAI_API_KEY": ""},
            clear=False,
        ):
            with self.assertRaises(Exception):
                configured_provider()

    def test_model_request_is_structured(self) -> None:
        from schemas.model import ModelMessage, ModelRequest

        request = ModelRequest(messages=[ModelMessage(role="user", content="hello")])
        self.assertEqual(request.messages[0].role, "user")
        self.assertEqual(request.temperature, 0.2)

    def test_available_providers_and_list_models_reflect_env(self) -> None:
        from services.model_router import available_providers, list_models

        with patch.dict(
            "os.environ",
            {
                "GOOGLE_AI_API_KEY": "test-gemini-key",
                "ANTHROPIC_API_KEY": "",
                "OPENAI_API_KEY": "",
                "LLM_API_KEY": "",
            },
            clear=False,
        ):
            providers = [name for name, _ in available_providers()]
            self.assertIn("gemini", providers)
            models = list_models()
            gemini = next(m for m in models if m["provider"] == "gemini")
            self.assertEqual(gemini["status"], "ONLINE")

    def test_complete_with_fallback_cascades_on_failure(self) -> None:
        from fastapi import HTTPException
        from schemas.model import ModelMessage, ModelRequest, ModelResponse
        from services.model_router import complete_with_fallback

        class FailingProvider:
            def complete(self, _payload):
                raise HTTPException(status_code=502, detail="primary failed")

        class WorkingProvider:
            def complete(self, _payload):
                return ModelResponse(model="gemini-2.5-flash", provider="gemini", content="ok")

        with patch(
            "services.model_router.available_providers",
            return_value=[("openai", FailingProvider()), ("gemini", WorkingProvider())],
        ):
            res = complete_with_fallback(ModelRequest(messages=[ModelMessage(role="user", content="ping")]))
            self.assertEqual(res.provider, "gemini")
            self.assertEqual(res.content, "ok")


if __name__ == "__main__":
    unittest.main()
