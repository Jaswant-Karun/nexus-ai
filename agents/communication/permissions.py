"""Sender verification, capability authorization, and organization isolation."""

from __future__ import annotations

from agents.communication.exceptions import UnauthorizedMessageError
from agents.communication.message import InternalMessage

SYSTEM_SENDERS = {"coordinator", "awse", "scheduler", "system", "validator", "critic", "planner"}


def verify_message_permissions(
    msg: InternalMessage,
    *,
    registered_agents: set[str],
    caller_org_id: str,
    workflow_org_id: str,
    caller_permissions: set[str] | None = None,
    required_permission: str = "agent:execute",
) -> None:
    if caller_org_id and workflow_org_id and caller_org_id != workflow_org_id:
        raise UnauthorizedMessageError(
            f"Organization isolation violation: caller org '{caller_org_id}' cannot access workflow org '{workflow_org_id}'."
        )

    sender = msg.sender_agent.strip().lower()
    if sender not in SYSTEM_SENDERS and sender not in registered_agents:
        raise UnauthorizedMessageError(f"Unverified message sender '{msg.sender_agent}'.")

    receiver = msg.receiver_agent.strip().lower()
    if receiver != "*" and receiver not in SYSTEM_SENDERS and receiver not in registered_agents:
        raise UnauthorizedMessageError(f"Unknown receiver agent '{msg.receiver_agent}'.")

    if caller_permissions is not None and caller_permissions:
        if "*" not in caller_permissions and required_permission not in caller_permissions:
            raise UnauthorizedMessageError(
                f"Caller lacks required capability permission '{required_permission}'."
            )
