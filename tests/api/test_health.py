from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import patch


API_ROOT = Path(__file__).parents[2] / "backend" / "api"
if str(API_ROOT) not in sys.path:
	sys.path.insert(0, str(API_ROOT))

from services.health_service import build_health_response  # noqa: E402


class HealthServiceTests(unittest.TestCase):
	def test_health_response_includes_expected_dependencies_and_providers(self) -> None:
		with patch.dict("os.environ", {"GOOGLE_AI_API_KEY": "test-key"}, clear=False):
			health = build_health_response()

		self.assertEqual(health.service, "nexus-api")
		self.assertIn(health.status, {"healthy", "degraded"})
		dep_names = {d.name for d in health.dependencies}
		self.assertTrue({"postgres", "redis", "vector-store", "ollama"}.issubset(dep_names))
		self.assertTrue(health.providers.get("google"))


if __name__ == "__main__":
	unittest.main()
