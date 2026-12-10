from __future__ import annotations

import gc
import importlib
import os
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import HTTPException

API_DIR = Path(__file__).resolve().parents[2] / "backend" / "api"
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))


class MemoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_file = Path(self._tmpdir.name) / "test_memory.db"
        os.environ["MEMORY_SQLITE_PATH"] = str(self._db_file)

        import services.memory_service as mem_svc

        self.mem_svc = importlib.reload(mem_svc)
        self.ns = "memory-test"
        self.mem_svc.clear_memories(self.ns)

    def tearDown(self) -> None:
        os.environ.pop("MEMORY_SQLITE_PATH", None)
        gc.collect()
        self._tmpdir.cleanup()

    def test_store_search_persist_across_reload_and_delete(self) -> None:
        from schemas.memory import MemoryCreateRequest, MemoryPolicy, MemorySearchRequest, MemoryUpdateRequest

        stored = self.mem_svc.store_memory(
            MemoryCreateRequest(
                content="User prefers concise technical architecture summaries.",
                scope="long_term",
                namespace=self.ns,
                importance=85,
            )
        )
        self.assertEqual(stored.namespace, self.ns)
        self.assertTrue(stored.approved)

        # Simulate process restart by reloading service module
        reloaded = importlib.reload(self.mem_svc)
        hits = reloaded.search_memories(
            MemorySearchRequest(query="concise technical", namespace=self.ns)
        )
        self.assertGreaterEqual(len(hits), 1)
        self.assertEqual(hits[0].id, stored.id)

        # Update / edit & disable
        updated = reloaded.update_memory(
            stored.id,
            MemoryUpdateRequest(content="Updated concise summary preference.", enabled=False),
            namespace=self.ns,
        )
        self.assertIsNotNone(updated)
        self.assertFalse(updated.enabled)
        self.assertEqual(
            reloaded.search_memories(MemorySearchRequest(query="concise summary", namespace=self.ns)),
            [],
        )

        # Disabled policy blocks writes & search
        reloaded.update_policy(MemoryPolicy(namespace=self.ns, memory_enabled=False))
        with self.assertRaises(HTTPException) as ctx:
            reloaded.store_memory(
                MemoryCreateRequest(content="Blocked while disabled", scope="working", namespace=self.ns)
            )
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(
            reloaded.search_memories(MemorySearchRequest(query="Updated concise", namespace=self.ns)),
            [],
        )

        reloaded.update_policy(MemoryPolicy(namespace=self.ns, memory_enabled=True))
        self.assertTrue(reloaded.delete_memory(stored.id, namespace=self.ns))

    def test_ttl_expiration_pruning(self) -> None:
        from schemas.memory import MemoryCreateRequest

        ephemeral = self.mem_svc.store_memory(
            MemoryCreateRequest(
                content="Short-lived working buffer token note",
                scope="working",
                namespace=self.ns,
                ttl_hours=1,
            )
        )
        # Force expires_at in the past to simulate TTL elapsed
        past_iso = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()
        with closing(sqlite3.connect(str(self._db_file))) as conn:
            conn.execute("UPDATE memories SET expires_at = ? WHERE id = ?", (past_iso, ephemeral.id))
            conn.commit()

        remaining = self.mem_svc.list_memories(namespace=self.ns)
        self.assertEqual([m.id for m in remaining], [])


if __name__ == "__main__":
    unittest.main()
