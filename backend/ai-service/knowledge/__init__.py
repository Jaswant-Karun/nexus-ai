"""NEXUS Local RAG and Knowledge Engine."""

from knowledge.engine import KnowledgeAccessError, LocalKnowledgeEngine, get_knowledge_engine
from knowledge.schemas import (
    Citation,
    GroundedAnswer,
    KnowledgeChunk,
    KnowledgeDocument,
    RetrievalHit,
    RetrievalResult,
)

__all__ = [
    "Citation",
    "GroundedAnswer",
    "KnowledgeAccessError",
    "KnowledgeChunk",
    "KnowledgeDocument",
    "LocalKnowledgeEngine",
    "RetrievalHit",
    "RetrievalResult",
    "get_knowledge_engine",
]
