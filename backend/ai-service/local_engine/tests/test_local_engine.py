"""Comprehensive tests for NEXUS Local Model Engine (Milestone 3)."""

from __future__ import annotations

import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

AI_SERVICE_DIR = Path(__file__).resolve().parents[2]
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from local_engine.config import LocalEngineConfig  # noqa: E402
from local_engine.engine import LocalModelEngine  # noqa: E402
from local_engine.exceptions import LocalEngineError  # noqa: E402
from local_engine.health import sanitize_health_dict  # noqa: E402


class _FakeRuntime:
    name = "fake-llama-cpp"

    def __init__(self, *, reply: str = "Hello from local engine", delay_s: float = 0.0) -> None:
        self.reply = reply
        self.delay_s = delay_s
        self.calls = 0

    def load(self, model_path: Path, *, n_ctx: int, n_threads: int):
        return {"path": model_path.name, "n_ctx": n_ctx, "n_threads": n_threads}

    def create_chat_completion(self, instance, *, messages, temperature, max_tokens, stream=False):
        self.calls += 1
        if self.delay_s > 0:
            time.sleep(self.delay_s)
        return {
            "choices": [{"message": {"content": self.reply}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 6, "total_tokens": 16},
        }

    def iter_stream_text(self, stream_iter):
        yield self.reply

    def count_tokens(self, instance, text: str) -> int:
        return max(1, len(text.split()))


class TestLocalModelEngine(unittest.TestCase):
    def _make_config(self, models_dir: Path, **overrides) -> LocalEngineConfig:
        defaults = dict(
            models_dir=models_dir,
            default_model="",
            inference_threads=4,
            max_memory_mb=4096,
            max_context=2048,
            max_concurrent_requests=1,
            inference_timeout_s=5.0,
        )
        defaults.update(overrides)
        return LocalEngineConfig(**defaults)

    def test_1_missing_model_directory(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            engine = LocalModelEngine(self._make_config(Path(tmp) / "nonexistent"), runtime=_FakeRuntime())
            with self.assertRaises(LocalEngineError) as ctx:
                engine.load_model("auto")
            self.assertEqual(ctx.exception.code, "MODEL_NOT_INSTALLED")

    def test_2_missing_model_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "llm").mkdir(parents=True)
            engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime())
            with self.assertRaises(LocalEngineError) as ctx:
                engine.load_model("auto")
            self.assertEqual(ctx.exception.code, "MODEL_NOT_INSTALLED")

            (Path(tmp) / "llm" / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 100)
            with self.assertRaises(LocalEngineError) as ctx2:
                engine.load_model("missing-model")
            self.assertEqual(ctx2.exception.code, "MODEL_NOT_FOUND")

    def test_3_invalid_model_path_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 100)
            engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime())
            with self.assertRaises(LocalEngineError) as ctx:
                engine.load_model("../../etc/passwd")
            self.assertEqual(ctx.exception.code, "INVALID_MODEL_CONFIGURATION")

    def test_4_5_6_metadata_load_and_unload(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)
            engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime())
            models = engine.list_installed_models()
            self.assertEqual(len(models), 1)
            self.assertEqual(models[0].quantization, "Q4_K_M")

            loaded = engine.load_model("qwen2.5-1.5b-q4_k_m")
            self.assertTrue(loaded["loaded"])
            self.assertEqual(engine.loader.loaded_model_id, "qwen2.5-1.5b-q4_k_m")

            unloaded = engine.unload_model()
            self.assertTrue(unloaded["unloaded"])
            self.assertIsNone(engine.loader.loaded_model_id)

    def test_7_15_local_generation_no_outbound_network(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)
            engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime(reply="Offline answer"))
            with patch.object(socket, "create_connection", side_effect=AssertionError("Network access forbidden")):
                resp = engine.generate([{"role": "user", "content": "Say hi"}])
            self.assertEqual(resp.content, "Offline answer")
            self.assertEqual(resp.total_tokens, 16)

    def test_8_9_structured_json_and_invalid_json_failure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)

            ok_engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime(reply='{"domain":"healthcare","ok":true}'))
            res = ok_engine.generate_structured([{"role": "user", "content": "JSON"}])
            self.assertEqual(res.parsed_json, {"domain": "healthcare", "ok": True})

            bad_engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime(reply="not valid json"))
            with self.assertRaises(LocalEngineError) as ctx:
                bad_engine.generate_structured([{"role": "user", "content": "JSON"}], max_format_retries=1)
            self.assertEqual(ctx.exception.code, "INFERENCE_FAILED")

    def test_10_inference_timeout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)
            engine = LocalModelEngine(self._make_config(Path(tmp), inference_timeout_s=0.1), runtime=_FakeRuntime(delay_s=0.4))
            with self.assertRaises(LocalEngineError) as ctx:
                engine.generate([{"role": "user", "content": "slow"}], timeout_s=0.1)
            self.assertEqual(ctx.exception.code, "INFERENCE_TIMEOUT")

    def test_11_resource_memory_limit(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)
            engine = LocalModelEngine(self._make_config(Path(tmp), max_memory_mb=128), runtime=_FakeRuntime())
            with self.assertRaises(LocalEngineError) as ctx:
                engine.load_model("auto")
            self.assertEqual(ctx.exception.code, "MODEL_OUT_OF_MEMORY")

    def test_12_concurrent_request_limit(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            llm_dir = Path(tmp) / "llm"
            llm_dir.mkdir(parents=True)
            (llm_dir / "qwen2.5-1.5b-q4_k_m.gguf").write_bytes(b"gguf" * 256)
            engine = LocalModelEngine(self._make_config(Path(tmp), max_concurrent_requests=1), runtime=_FakeRuntime(delay_s=0.35))
            errors: list[LocalEngineError] = []

            def _worker():
                try:
                    engine.generate([{"role": "user", "content": "hi"}], timeout_s=0.05)
                except LocalEngineError as exc:
                    errors.append(exc)

            t1 = threading.Thread(target=lambda: engine.generate([{"role": "user", "content": "first"}], timeout_s=2.0))
            t1.start()
            time.sleep(0.05)
            _worker()
            t1.join()
            self.assertTrue(any(e.code == "CONCURRENT_LIMIT_REACHED" for e in errors))

    def test_13_14_health_and_restart_behavior(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            engine = LocalModelEngine(self._make_config(Path(tmp)), runtime=_FakeRuntime())
            h = sanitize_health_dict(engine.get_health())
            self.assertEqual(h["error_code"], "MODEL_NOT_INSTALLED")
            self.assertNotIn("models_dir", h)


if __name__ == "__main__":
    unittest.main()
