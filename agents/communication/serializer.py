"""Safe JSON serialization and sensitive-data redaction for internal tracing."""

from __future__ import annotations

import json
from typing import Any

from agents.communication.message import InternalMessage

_SENSITIVE_KEYS = {"password", "token", "secret", "api_key", "apikey", "authorization", "cookie", "jwt"}


def redact_dict(data: Any) -> Any:
    if isinstance(data, dict):
        out: dict[str, Any] = {}
        for k, v in data.items():
            if any(sk in k.lower() for sk in _SENSITIVE_KEYS):
                out[k] = "[REDACTED]"
            else:
                out[k] = redact_dict(v)
        return out
    if isinstance(data, list):
        return [redact_dict(item) for item in data]
    return data


def serialize_message(msg: InternalMessage) -> str:
    return msg.model_dump_json()


def deserialize_message(raw: str) -> InternalMessage:
    return InternalMessage.model_validate_json(raw)


def sanitize_message_for_trace(msg: InternalMessage) -> dict[str, Any]:
    return {
        "message_id": msg.message_id,
        "workflow_id": msg.workflow_id,
        "execution_id": msg.execution_id,
        "task_id": msg.task_id,
        "sender_agent": msg.sender_agent,
        "receiver_agent": msg.receiver_agent,
        "message_type": msg.message_type.value,
        "timestamp": msg.timestamp,
        "correlation_id": msg.correlation_id,
        "parent_message_id": msg.parent_message_id,
        "priority": msg.priority,
        "status": msg.status.value,
        "payload_keys": sorted(msg.payload.keys()),
    }
