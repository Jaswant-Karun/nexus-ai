"""Token counting helper for local GGUF models."""

from __future__ import annotations

from typing import Any

from local_engine.runtime import LlamaCppRuntime


def count_message_tokens(
    runtime: LlamaCppRuntime,
    instance: Any,
    messages: list[dict[str, str]],
) -> int:
    total = 0
    for m in messages:
        total += runtime.count_tokens(instance, m.get("content", "")) + 4
    return max(1, total)
