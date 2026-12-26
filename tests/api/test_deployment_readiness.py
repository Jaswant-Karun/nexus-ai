from __future__ import annotations

import importlib.util
import os
import sys
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
AI_SERVICE_DIR = ROOT / "backend" / "ai-service"
GATEWAY_PATH = ROOT / "backend" / "gateway" / "main.py"


class DeploymentReadinessPythonTests(unittest.TestCase):
    def test_ai_service_health_and_strict_cors(self) -> None:
        prev_cwd = os.getcwd()
        prev_cors = os.environ.get("CORS_ALLOWED_ORIGINS")
        os.environ["CORS_ALLOWED_ORIGINS"] = "https://app.nexus.example"
        saved_modules = {
            k: sys.modules.pop(k)
            for k in list(sys.modules)
            if k == "routers" or k.startswith("routers.") or k == "services" or k.startswith("services.") or k == "config"
        }
        sys.path.insert(0, str(AI_SERVICE_DIR))
        try:
            os.chdir(str(AI_SERVICE_DIR))
            spec = importlib.util.spec_from_file_location("ai_service_deploy_main", str(AI_SERVICE_DIR / "main.py"))
            mod = importlib.util.module_from_spec(spec)
            assert spec and spec.loader
            sys.modules[spec.name] = mod
            spec.loader.exec_module(mod)

            origins = mod._resolve_cors_origins()
            self.assertNotIn("*", origins)
            self.assertIn("https://app.nexus.example", origins)

            client = TestClient(mod.app)
            res = client.get("/health")
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertIn("dependencies", body)
            self.assertIn("redis", body["dependencies"])
            self.assertIn("qdrant", body["dependencies"])
        finally:
            os.chdir(prev_cwd)
            for k in list(sys.modules):
                if k == "routers" or k.startswith("routers.") or k == "services" or k.startswith("services.") or k == "config":
                    sys.modules.pop(k, None)
            sys.modules.update(saved_modules)
            if prev_cors is None:
                os.environ.pop("CORS_ALLOWED_ORIGINS", None)
            else:
                os.environ["CORS_ALLOWED_ORIGINS"] = prev_cors

    def test_gateway_cors_never_uses_wildcard(self) -> None:
        os.environ.setdefault("JWT_SECRET", "nexus-gateway-deploy-test-secret-32chars")
        spec = importlib.util.spec_from_file_location("nexus_gateway_deploy_check", str(GATEWAY_PATH))
        mod = importlib.util.module_from_spec(spec)
        assert spec and spec.loader
        sys.modules[spec.name] = mod
        spec.loader.exec_module(mod)

        client = TestClient(mod.app)
        res = client.get("/health", headers={"Origin": "https://untrusted.attacker.test"})
        self.assertEqual(res.status_code, 200)
        self.assertNotEqual(res.headers.get("access-control-allow-origin"), "*")


if __name__ == "__main__":
    unittest.main()
