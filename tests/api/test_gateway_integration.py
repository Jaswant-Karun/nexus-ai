from __future__ import annotations

import importlib.util
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import jwt
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
GATEWAY_PATH = ROOT / "backend" / "gateway" / "main.py"
CORE_API_ROOT = ROOT / "backend" / "api"

# Clear local env dependency overrides before importing gateway
TEST_JWT_SECRET = "nexus-gateway-test-jwt-secret-32chars"
os.environ.setdefault("JWT_SECRET", TEST_JWT_SECRET)


def _load_gateway_module():
    spec = importlib.util.spec_from_file_location("nexus_gateway_main", str(GATEWAY_PATH))
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


def _make_jwt(role: str = "MEMBER", token_type: str = "access", exp_offset: int = 900) -> str:
    import time

    now = int(time.time())
    return jwt.encode(
        {
            "sub": "usr-gw-test-1",
            "email": "gw@nexus.test",
            "name": "Gateway Test",
            "role": role,
            "orgId": "org-gw-1",
            "authType": "jwt",
            "tokenType": token_type,
            "iat": now,
            "exp": now + exp_offset,
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )


class GatewayAndBackendIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.gw = _load_gateway_module()
        cls.gw.settings.jwt_secret = TEST_JWT_SECRET
        cls.client = TestClient(cls.gw.app)

    def setUp(self) -> None:
        with self.gw._rate_lock:
            self.gw._rate_buckets.clear()

    def test_unauthenticated_requests_are_rejected_and_request_id_is_returned(self) -> None:
        res = self.client.get("/api/v1/agents")
        self.assertEqual(res.status_code, 401)
        body = res.json()
        self.assertFalse(body["success"])
        self.assertEqual(body["code"], "UNAUTHORIZED")
        self.assertIn("X-Request-Id", res.headers)
        self.assertEqual(body["request_id"], res.headers["X-Request-Id"])

    def test_2fa_challenge_token_is_rejected_at_gateway(self) -> None:
        challenge_jwt = _make_jwt(token_type="2fa_challenge")
        res = self.client.get(
            "/api/v1/agents",
            headers={"Authorization": f"Bearer {challenge_jwt}"},
        )
        self.assertEqual(res.status_code, 401)

    def test_agents_endpoint_connects_to_ai_service_and_propagates_auth(self) -> None:
        captured: dict[str, object] = {}

        async def mock_handler(request: httpx.Request) -> httpx.Response:
            captured["url"] = str(request.url)
            captured["headers"] = dict(request.headers)
            return httpx.Response(
                200,
                json={
                    "active_provider": "ollama",
                    "active_model": "llama3.2",
                    "total": 2,
                    "agents": [
                        {"type": "analytics", "name": "Data Analyst Agent"},
                        {"type": "research", "name": "Research Agent"},
                    ],
                },
            )

        token = _make_jwt(role="ADMIN")
        mock_client = httpx.AsyncClient(transport=httpx.MockTransport(mock_handler))
        with patch.object(self.gw, "get_http_client", return_value=mock_client):
            res = self.client.get(
                "/api/v1/agents",
                headers={"Authorization": f"Bearer {token}", "X-Request-Id": "req-gw-agents-1"},
            )

        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["request_id"], "req-gw-agents-1")
        self.assertEqual(len(body["data"]), 2)
        self.assertEqual(body["meta"]["active_provider"], "ollama")
        headers = captured["headers"]
        assert isinstance(headers, dict)
        self.assertEqual(headers.get("x-user-id"), "usr-gw-test-1")
        self.assertEqual(headers.get("x-org-id"), "org-gw-1")
        self.assertEqual(headers.get("x-user-role"), "ADMIN")
        self.assertEqual(headers.get("x-gateway-forwarded"), "true")

    def test_get_retries_safely_on_transient_503_and_post_does_not_retry(self) -> None:
        get_attempts = {"count": 0}

        async def get_flaky_handler(request: httpx.Request) -> httpx.Response:
            get_attempts["count"] += 1
            if get_attempts["count"] < 2:
                return httpx.Response(503, json={"detail": "booting"})
            return httpx.Response(200, json={"active_provider": "auto", "active_model": "m1", "total": 1, "agents": [{"type": "code"}]})

        token = _make_jwt(role="MEMBER")
        mock_get_client = httpx.AsyncClient(transport=httpx.MockTransport(get_flaky_handler))
        with patch.object(self.gw, "get_http_client", return_value=mock_get_client), patch.object(self.gw, "settings", self.gw.settings.model_copy(update={"retry_backoff_s": 0.01})):
            res = self.client.get("/api/v1/agents", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(get_attempts["count"], 2)

        post_attempts = {"count": 0}

        async def post_503_handler(request: httpx.Request) -> httpx.Response:
            post_attempts["count"] += 1
            return httpx.Response(503, json={"detail": "provider offline"})

        mock_post_client = httpx.AsyncClient(transport=httpx.MockTransport(post_503_handler))
        with patch.object(self.gw, "get_http_client", return_value=mock_post_client):
            post_res = self.client.post(
                "/api/v1/agents/run",
                headers={"Authorization": f"Bearer {token}"},
                json={"agent_type": "analytics", "task": "Analyze monthly latency"},
            )
        self.assertEqual(post_res.status_code, 503)
        self.assertEqual(post_attempts["count"], 1)

    def test_validation_and_role_authorization(self) -> None:
        member_token = _make_jwt(role="MEMBER")
        invalid_res = self.client.post(
            "/api/v1/agents/run",
            headers={"Authorization": f"Bearer {member_token}"},
            json={"agent_type": "analytics", "task": "hi"},
        )
        self.assertEqual(invalid_res.status_code, 422)
        self.assertEqual(invalid_res.json()["code"], "VALIDATION_ERROR")

        forbidden_res = self.client.get(
            "/api/v1/ai/nexus-agent/export-training-data",
            headers={"Authorization": f"Bearer {member_token}"},
        )
        self.assertEqual(forbidden_res.status_code, 403)
        self.assertEqual(forbidden_res.json()["code"], "FORBIDDEN")

    def test_gateway_rate_limit_enforces_429(self) -> None:
        token = _make_jwt(role="MEMBER")
        with patch.object(self.gw.settings, "rate_limit_requests", 2):
            for _ in range(2):
                # 404 still triggers rate limit bucket increment safely without external calls
                self.client.get("/api/v1/unknown-check", headers={"Authorization": f"Bearer {token}"})
            limited = self.client.get("/api/v1/unknown-check", headers={"Authorization": f"Bearer {token}"})
        self.assertEqual(limited.status_code, 429)
        self.assertEqual(limited.json()["code"], "RATE_LIMITED")
        self.assertIn("Retry-After", limited.headers)

    def test_gateway_health_aggregates_offline_and_ready_services(self) -> None:
        async def probe_mock(name: str, url: str):
            return {"service": name, "url": url, "status": "offline" if name == "ai-service" else "ready", "latency_ms": 1.0}

        with patch.object(self.gw, "_probe_service", new=AsyncMock(side_effect=probe_mock)):
            res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "degraded")
        self.assertEqual(body["services"]["ai_service"]["status"], "offline")

    def test_core_api_rejects_unauthenticated_orchestration_and_tokens(self) -> None:
        from _isolation import activate_service_root

        restore = activate_service_root(str(CORE_API_ROOT))
        try:
            import main as core_api_main

            core_client = TestClient(core_api_main.app)
            orch_res = core_client.post("/v1/orchestration/plan", json={"problem": "Design reliable API routing"})
            self.assertEqual(orch_res.status_code, 401)
            tok_res = core_client.post("/v1/tokens", json={"label": "bypass"})
            self.assertEqual(tok_res.status_code, 401)
            health_res = core_client.get("/v1/health/ready")
            self.assertEqual(health_res.status_code, 200)
            self.assertIn("X-Request-Id", health_res.headers)
        finally:
            restore()


if __name__ == "__main__":
    unittest.main()
