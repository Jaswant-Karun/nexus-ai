from __future__ import annotations

import importlib
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
AI_SERVICE_ROOT = str(ROOT / "backend" / "ai-service")
AGENTS_ROOT = str(ROOT / "agents")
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
)


class AgentsRegistryApiTests(unittest.TestCase):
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

        sys.path = [AI_SERVICE_ROOT, AGENTS_ROOT] + [
            p for p in sys.path if p not in (AI_SERVICE_ROOT, AGENTS_ROOT) and p not in CONFLICTING_ROOTS
        ]
        importlib.invalidate_caches()

        import main as ai_main
        from providers.base import EmbeddingResult, ProviderError, ProviderResponse
        from shared.registry import execute_registered_agent, list_registered_agents

        cls.app = ai_main.app
        cls.EmbeddingResult = EmbeddingResult
        cls.ProviderError = ProviderError
        cls.ProviderResponse = ProviderResponse
        cls.execute_registered_agent = staticmethod(execute_registered_agent)
        cls.list_registered_agents = staticmethod(list_registered_agents)
        cls.client = TestClient(cls.app)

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
        sys.path = [AI_SERVICE_ROOT, AGENTS_ROOT] + [
            p for p in sys.path if p not in (AI_SERVICE_ROOT, AGENTS_ROOT) and p not in CONFLICTING_ROOTS
        ]
        sys.modules.update(self._ai_modules)
        self._tmp = tempfile.TemporaryDirectory()
        self._prev_agent_db = os.environ.get("AGENT_DB_PATH")
        self._prev_mem_db = os.environ.get("MEMORY_AGENT_DB_PATH")
        os.environ["AGENT_DB_PATH"] = os.path.join(self._tmp.name, "agents.db")
        os.environ["MEMORY_AGENT_DB_PATH"] = os.path.join(self._tmp.name, "memory.db")

    def tearDown(self) -> None:
        for key, prev in (("AGENT_DB_PATH", self._prev_agent_db), ("MEMORY_AGENT_DB_PATH", self._prev_mem_db)):
            if prev is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = prev
        self._tmp.cleanup()

    def test_registry_lists_all_13_agents_with_contracts(self) -> None:
        res = self.client.get("/api/v1/agents/registry")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["total"], 13)
        expected = {
            "analytics",
            "code",
            "critic",
            "knowledge",
            "memory",
            "planner",
            "reasoning",
            "recommendation",
            "report",
            "research",
            "search",
            "summarizer",
            "validator",
        }
        got = {a["type"] for a in body["agents"]}
        self.assertEqual(got, expected)
        for item in body["agents"]:
            self.assertEqual(item["version"], "2.0.0")
            self.assertGreaterEqual(len(item["tools"]), 1)
            self.assertGreaterEqual(len(item["permissions"]), 1)
            self.assertIn("metrics", item)

    def test_execute_all_13_agents_directly_and_via_api(self) -> None:
        def fake_complete(messages, **_kwargs):
            last_user = messages[-1]["content"].lower()
            if "follow-up" in last_user:
                content = "1. What is sensor battery life?\n2. How does salinity affect calibration?"
            elif "keywords" in last_user:
                content = "irrigation, telemetry, sensors, efficiency"
            elif "python" in last_user:
                content = "```python\ndef ping() -> str:\n    return 'pong'\n```"
            else:
                content = "Structured synthesis citing [Doc 1] and [Source 1] and [Result 1] with verified metrics."
            return self.ProviderResponse(
                content=content,
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=64,
                cost_usd=0.0002,
            )

        def fake_complete_json(messages, **_kwargs):
            text = " ".join(m["content"].lower() for m in messages)
            if "subtasks" in text:
                parsed = {
                    "plan_id": "plan_test",
                    "goal": "Smart irrigation plan",
                    "strategy": "DAG",
                    "reasoning": "Sensor setup first",
                    "subtasks": [
                        {"id": "t1", "title": "Research sensors", "description": "Compare probes", "agent_role": "research", "depends_on": []},
                    ],
                    "execution_order": ["t1"],
                }
            elif "overall_score" in text:
                parsed = {
                    "overall_score": 8.8,
                    "scores": {"accuracy": 9, "completeness": 9, "clarity": 8, "safety": 9, "actionability": 9},
                    "strengths": ["Clear"],
                    "weaknesses": [],
                    "suggestions": [],
                    "verdict": "approved",
                    "revised_output": "",
                }
            else:
                parsed = {
                    "valid": True,
                    "confidence": 0.95,
                    "issues": [],
                    "safe": True,
                    "hallucinations_detected": False,
                    "score": 90,
                    "verdict": "pass",
                    "feedback": "Looks valid.",
                }
            return parsed, self.ProviderResponse(
                content=json.dumps(parsed),
                model="gemini-2.5-flash",
                provider="gemini",
                total_tokens=72,
                cost_usd=0.0003,
            )

        fake_emb = self.EmbeddingResult(
            embeddings=[[1.0, 0.0], [0.95, 0.1], [0.2, 0.9]],
            model="text-embedding-004",
            provider="gemini",
            dimensions=2,
            total_tokens=15,
        )

        payloads: dict[str, dict] = {
            "analytics": {"task": "Analyze drip sensor yields", "data": {"series": [10, 11, 10, 40]}},
            "code": {"task": "Write python ping helper", "data": {"language": "python"}},
            "critic": {"task": "Review architecture memo", "context": "API gateway design"},
            "knowledge": {"task": "What does Doc 1 state?", "documents": ["Token rotation is 15 minutes."]},
            "memory": {"task": "Store infrastructure note", "context": "Deployment targets port 8001."},
            "planner": {"task": "Build smart irrigation system", "max_steps": 3},
            "reasoning": {"task": "Monolith vs microservices?", "strategy": "chain_of_thought"},
            "recommendation": {"task": "Best vector store", "documents": ["Qdrant", "Plain CSV"], "top_k": 2},
            "report": {"task": "Readiness report", "data": {"uptime": "99.9%"}},
            "research": {"task": "Drip telemetry trade-offs", "documents": ["LoRaWAN reaches 10km."]},
            "search": {"task": "rate limiting", "documents": ["Gateway enforces 60 req/min."]},
            "summarizer": {"task": "Summarize telemetry metrics across nodes", "strategy": "bullet"},
            "validator": {"task": '{"status": "ok"}', "data": {"schema": {"required": ["status"]}}},
        }

        with (
            patch("shared.base.complete", side_effect=fake_complete),
            patch("shared.base.complete_json", side_effect=fake_complete_json),
            patch("shared.llm_client.embed_texts", return_value=fake_emb),
        ):
            for agent_type, body in payloads.items():
                direct_res = self.execute_registered_agent(agent_type, body)
                self.assertTrue(direct_res.success, f"Direct run failed for {agent_type}: {direct_res.error}")
                self.assertEqual(direct_res.status, "completed")
                self.assertGreaterEqual(len(direct_res.logs), 2)

            for agent_type, body in payloads.items():
                api_res = self.client.post(
                    "/api/v1/agents/run",
                    json={"agent_type": agent_type, **body},
                    headers={"x-user-id": "usr_test", "x-org-id": "org_test", "x-user-role": "MEMBER"},
                )
                self.assertEqual(api_res.status_code, 200, f"API run failed for {agent_type}: {api_res.text}")
                parsed = api_res.json()
                self.assertTrue(parsed["success"])
                self.assertEqual(parsed["agent_type"], agent_type)
                self.assertTrue(parsed["execution_id"].startswith("exec_"))
                self.assertTrue(bool(parsed["answer"]))

        exec_res = self.client.get("/api/v1/agents/executions?limit=50")
        self.assertEqual(exec_res.status_code, 200)
        exec_body = exec_res.json()
        self.assertEqual(exec_body["total"], 26)
        self.assertEqual(exec_body["metrics"]["total_executions"], 26)
        self.assertEqual(exec_body["metrics"]["success_rate"], 100.0)

        logs_res = self.client.get("/api/v1/agents/logs?limit=20")
        self.assertEqual(logs_res.status_code, 200)
        self.assertEqual(len(logs_res.json()["logs"]), 20)

    def test_config_patch_disable_rbac_and_provider_503(self) -> None:
        self.assertEqual(self.client.get("/api/v1/agents/nonexistent").status_code, 404)
        self.assertEqual(
            self.client.post("/api/v1/agents/run", json={"agent_type": "nonexistent", "task": "hello"}).status_code,
            400,
        )

        self.assertEqual(
            self.client.patch(
                "/api/v1/agents/analytics",
                json={"enabled": False},
                headers={"x-user-role": "GUEST"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/agents/run",
                json={"agent_type": "analytics", "task": "Analyze revenue"},
                headers={"x-user-role": "GUEST"},
            ).status_code,
            403,
        )

        patch_res = self.client.patch(
            "/api/v1/agents/analytics",
            json={"enabled": False, "timeout_seconds": 30},
            headers={"x-user-role": "ADMIN"},
        )
        self.assertEqual(patch_res.status_code, 200)
        self.assertFalse(patch_res.json()["agent"]["enabled"])

        disabled_run = self.client.post(
            "/api/v1/agents/run",
            json={"agent_type": "analytics", "task": "Analyze revenue"},
            headers={"x-user-role": "MEMBER"},
        )
        self.assertEqual(disabled_run.status_code, 409)

        self.client.patch(
            "/api/v1/agents/analytics",
            json={"enabled": True},
            headers={"x-user-role": "ADMIN"},
        )
        with patch(
            "shared.base.complete",
            side_effect=self.ProviderError(
                503,
                "No AI provider API key configured",
                provider="gemini",
                reason="missing_credentials",
                retryable=False,
            ),
        ):
            unavail = self.client.post(
                "/api/v1/agents/run",
                json={"agent_type": "analytics", "task": "Analyze revenue"},
                headers={"x-user-role": "MEMBER"},
            )
        self.assertEqual(unavail.status_code, 503)

        reg = self.list_registered_agents()
        analytics_entry = next(a for a in reg if a["type"] == "analytics")
        # Counts forbidden (GUEST) + disabled + missing_credentials runs
        self.assertEqual(analytics_entry["metrics"]["failed_runs"], 3)


if __name__ == "__main__":
    unittest.main()
