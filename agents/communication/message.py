"""Strict Pydantic v2 internal message envelope and validation."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel, Field, field_validator

from agents.communication.message_types import MessagePriority, MessageStatus, MessageType

MAX_PAYLOAD_BYTES = 256 * 1024  # 256 KB guard per internal message


def _assert_safe_json_value(val: Any) -> None:
    if val is None or isinstance(val, (bool, int, float, str)):
        return
    if isinstance(val, list):
        for item in val:
            _assert_safe_json_value(item)
        return
    if isinstance(val, dict):
        for k, v in val.items():
            if not isinstance(k, str):
                raise ValueError("Payload dictionary keys must be strings.")
            _assert_safe_json_value(v)
        return
    raise ValueError(f"Unsafe or non-JSON-serializable object type in payload: {type(val).__name__}")


class InternalMessage(BaseModel):
    message_id: str = Field(default_factory=lambda: f"msg_{uuid.uuid4().hex[:16]}")
    conversation_id: str = Field(default="", max_length=128)
    workflow_id: str = Field(default="", max_length=128)
    execution_id: str = Field(default="", max_length=128)
    task_id: str = Field(default="", max_length=128)
    sender_agent: str = Field(min_length=1, max_length=64)
    receiver_agent: str = Field(min_length=1, max_length=64)
    message_type: MessageType
    payload: dict[str, Any] = Field(default_factory=dict)
    timestamp: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    correlation_id: str = Field(default_factory=lambda: f"corr_{uuid.uuid4().hex[:12]}")
    parent_message_id: str | None = Field(default=None, max_length=128)
    schema_version: str = Field(default="1.0", max_length=16)
    priority: int = Field(default=MessagePriority.NORMAL.value, ge=1, le=10)
    status: MessageStatus = MessageStatus.PENDING

    @field_validator("payload")
    @classmethod
    def validate_payload_safe_and_bounded(cls, v: dict[str, Any]) -> dict[str, Any]:
        _assert_safe_json_value(v)
        encoded = json.dumps(v, separators=(",", ":")).encode("utf-8")
        if len(encoded) > MAX_PAYLOAD_BYTES:
            raise ValueError(f"Payload exceeds maximum allowed size ({MAX_PAYLOAD_BYTES} bytes).")
        return v


class AgentResult(BaseModel):
    success: bool
    agent_id: str
    task_id: str
    execution_id: str
    output: dict[str, Any] = Field(default_factory=dict)
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)
    execution_duration: float = 0.0
    metadata: dict[str, Any] = Field(default_factory=dict)
