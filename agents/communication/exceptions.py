"""Typed exceptions for NEXUS Internal Agent Communication Engine."""

from __future__ import annotations


class CommunicationError(Exception):
    def __init__(self, code: str, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class MessageValidationError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("MESSAGE_VALIDATION_ERROR", message, status_code=422)


class UnauthorizedMessageError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("UNAUTHORIZED_MESSAGE", message, status_code=403)


class CircularDependencyError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("CIRCULAR_DEPENDENCY", message, status_code=400)


class CollaborationLimitError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("COLLABORATION_LIMIT_REACHED", message, status_code=429)


class TaskQueueFullError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("TASK_QUEUE_FULL", message, status_code=429)


class StateConflictError(CommunicationError):
    def __init__(self, message: str) -> None:
        super().__init__("STATE_CONFLICT", message, status_code=409)
