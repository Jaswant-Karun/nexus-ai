from __future__ import annotations

import importlib.util
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

_ROOT = Path(__file__).resolve().parents[3]
_AGENTS_DIR = _ROOT / "agents"
_AI_SERVICE = _ROOT / "backend" / "ai-service"
for p in (str(_AGENTS_DIR), str(_AI_SERVICE)):
    if p not in sys.path:
        sys.path.insert(0, p)

from providers.base import ProviderError, ProviderResponse  # noqa: E402
from shared.store import get_agent_metrics  # noqa: E402

_MOD_PATH = _AGENTS_DIR / "memory-agent" / "agent.py"
_SPEC = importlib.util.spec_from_file_location("nexus_test_memory_agent", str(_MOD_PATH))
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _MOD
_SPEC.loader.exec_module(_MOD)


class TestMemoryAgent(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._prev_agent_db = os.environ.get("AGENT_DB_PATH")
        self._prev_mem_db = os.environ.get("MEMORY_AGENT_DB_PATH")
        os.environ["AGENT_DB_PATH"] = os.path.join(self._tmp.name, "agents.db")
        os.environ["MEMORY_AGENT_DB_PATH"] = os.path.join(self._tmp.name, "memory.db")

    def tearDown(self) -> None:
        for k, prev in (("AGENT_DB_PATH", self._prev_agent_db), ("MEMORY_AGENT_DB_PATH", self._prev_mem_db)):
            if prev is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = prev
        self._tmp.cleanup()

    def test_sqlite_store_recall_across_instances_and_summarize(self) -> None:
        writer = _MOD.create_agent()
        stored = writer.execute(
            {
                "task": "Save infrastructure fact",
                "context": "NEXUS AI runs PostgreSQL on port 5432 and Qdrant for vectors.",
                "data": {"importance": 0.9},
            }
        )
        self.assertTrue(stored.success)
        self.assertEqual(len(stored.data["memories"]), 1)

        # Fresh instance should still recall from SQLite
        reader = _MOD.create_agent()
        recalled = reader.execute({"task": "PostgreSQL port 5432"})
        self.assertTrue(recalled.success)
        self.assertEqual(len(recalled.data["memories"]), 1)
        self.assertIn("5432", recalled.data["memories"][0]["content"])

        mock_resp = ProviderResponse(content="Uses PostgreSQL 5432 and Qdrant.", model="gemini-2.5-flash", provider="gemini", total_tokens=30)
        with patch("shared.base.complete", return_value=mock_resp):
            digest = reader.execute({"task": "digest", "data": {"action": "summarize"}})
        self.assertTrue(digest.success)
        self.assertIn("PostgreSQL", digest.answer)
        self.assertEqual(get_agent_metrics("memory")["total_executions"], 3)

    def test_permissions_and_failure_isolation(self) -> None:
        agent = _MOD.create_agent()
        self.assertEqual(
            agent.execute({"task": "recall", "caller_permissions": ["agent:execute"]}).status,
            "forbidden",
        )
        agent.store("sample entry")
        with patch(
            "shared.base.complete",
            side_effect=ProviderError(400, "bad summarize request", provider="gemini", retryable=False),
        ):
            failed = agent.execute({"task": "digest", "data": {"action": "summarize"}, "max_retries": 0})
        self.assertEqual(failed.status, "failed")


if __name__ == "__main__":
    unittest.main()
