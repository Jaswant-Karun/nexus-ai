"""Deterministic memory extraction, duplicate detection, and contradiction detection."""

from __future__ import annotations

import re

from memory.schemas import MemoryRecord

_SENSITIVE_RE = re.compile(r"\b(password|secret|api[_-]?key|bearer\s+[a-z0-9._-]+|sk-[a-z0-9]{10,})\b", re.I)


def redact_sensitive_text(text: str) -> str:
    return _SENSITIVE_RE.sub("[REDACTED]", (text or "").strip())


def normalize_memory_key(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9_]+", (text or "").lower()))[:160]


def detect_contradiction(existing_content: str, candidate_content: str) -> bool:
    """Detect simple explicit polarity contradictions on shared subject tokens."""
    a = existing_content.lower()
    b = candidate_content.lower()
    neg_pairs = [("enable", "disable"), ("allow", "deny"), ("use ", "avoid "), ("true", "false"), ("always", "never")]
    a_words = set(re.findall(r"[a-z0-9_]{4,}", a))
    b_words = set(re.findall(r"[a-z0-9_]{4,}", b))
    if len(a_words & b_words) < 2:
        return False
    for pos, neg in neg_pairs:
        if (pos in a and neg in b) or (neg in a and pos in b):
            return True
    return False


def compute_confidence(source_type: str, verification_status: str) -> float:
    """Transparent deterministic confidence assignment."""
    if verification_status == "user_verified":
        return 0.95
    if verification_status == "system_confirmed":
        return 0.85
    if source_type == "workflow":
        return 0.80
    return 0.55


def extract_candidate_memories(text: str) -> list[dict[str, str]]:
    """Extract explicit user-provided facts/decisions deterministically without fake LLM claims."""
    candidates: list[dict[str, str]] = []
    for line in (text or "").splitlines():
        clean = redact_sensitive_text(line)
        if len(clean) < 12:
            continue
        if re.search(r"\b(decided|constraint|requirement|must|prefer|architecture|stack|milestone)\b", clean, re.I):
            candidates.append({
                "content": clean[:1000],
                "source_type": "user_fact",
                "verification_status": "user_verified",
            })
    return candidates[:10]
