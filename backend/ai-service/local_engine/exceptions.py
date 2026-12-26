"""Structured error codes and exceptions for NEXUS Local Model Engine."""

from __future__ import annotations

from typing import Literal

LocalEngineErrorCode = Literal[
    "MODEL_NOT_INSTALLED",
    "MODEL_NOT_FOUND",
    "MODEL_LOAD_FAILED",
    "MODEL_OUT_OF_MEMORY",
    "MODEL_NOT_LOADED",
    "INFERENCE_TIMEOUT",
    "INFERENCE_FAILED",
    "INVALID_MODEL_CONFIGURATION",
    "CONCURRENT_LIMIT_REACHED",
]


class LocalEngineError(Exception):
    """Domain exception with deterministic NEXUS error code and HTTP status."""

    def __init__(
        self,
        code: LocalEngineErrorCode,
        message: str,
        *,
        status_code: int = 503,
        model_id: str = "",
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.model_id = model_id
