from __future__ import annotations

import unittest
from unittest.mock import patch

from _isolation import API_ROOT, activate_service_root


class HealthServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._restore = activate_service_root(API_ROOT)

    def tearDown(self) -> None:
        self._restore()

    def test_health_response_includes_expected_dependencies_and_providers(self) -> None:
        from services.health_service import build_health_response

        with patch.dict("os.environ", {"GOOGLE_AI_API_KEY": "test-key"}, clear=False):
            health = build_health_response()

        self.assertEqual(health.service, "nexus-api")
        self.assertIn(health.status, {"healthy", "degraded"})
        dep_names = {d.name for d in health.dependencies}
        self.assertTrue({"postgres", "redis", "vector-store", "ollama"}.issubset(dep_names))
        self.assertTrue(health.providers.get("google"))


if __name__ == "__main__":
    unittest.main()
