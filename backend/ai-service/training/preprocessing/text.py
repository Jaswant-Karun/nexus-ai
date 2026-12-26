"""Text preprocessing and deterministic feature extraction for NEXUS specialized models."""

from __future__ import annotations

import math
import re
from typing import Iterable

import numpy as np

_OBJECTIVE_RE = re.compile(r"\b(and|also|include|including|plus|with|as well as|generate|analyze|compare|design|build)\b", re.I)
_CONSTRAINT_RE = re.compile(r"\b(must|should|without|budget|low-cost|offline|cpu|ram|privacy|hipaa|limit|max|min|strict|under)\b", re.I)
_DEPENDENCY_RE = re.compile(r"\b(then|after|before|depends|parallel|sequential|conditional|pipeline|workflow|stage|first|finally)\b", re.I)
_REASONING_RE = re.compile(r"\b(why|trade-off|risk|feasibility|compare|evaluate|architecture|strategy|root cause|bottleneck)\b", re.I)
_OUTPUT_RE = re.compile(r"\b(report|pdf|roadmap|table|json|schema|audit|checklist|benchmark|matrix)\b", re.I)
_CITATION_RE = re.compile(r"\[[0-9]+\]")
_CONTRADICTION_RE = re.compile(r"\b(always|never|100%|guaranteed|unhackable|although .* required)\b", re.I)
_INCOMPLETE_RE = re.compile(r"^(todo|tbd|pending|error|no data|n/a)\b", re.I)


def clean_text(text: str) -> str:
    return " ".join((text or "").strip().split())


def extract_complexity_features(texts: Iterable[str]) -> np.ndarray:
    rows: list[list[float]] = []
    for raw in texts:
        text = clean_text(raw)
        words = text.split()
        word_count = len(words)
        rows.append([
            min(1.0, word_count / 60.0),
            float(len(_OBJECTIVE_RE.findall(text))),
            float(len(_CONSTRAINT_RE.findall(text))),
            float(len(_DEPENDENCY_RE.findall(text))),
            float(len(_REASONING_RE.findall(text))),
            float(len(_OUTPUT_RE.findall(text))),
            float(text.count(",") + text.count(";")),
        ])
    return np.asarray(rows, dtype=np.float32)


def extract_retrieval_features(query: str, passage: str) -> list[float]:
    q_terms = re.findall(r"[a-z0-9_]{2,}", (query or "").lower())
    p_terms = re.findall(r"[a-z0-9_]{2,}", (passage or "").lower())
    if not q_terms or not p_terms:
        return [0.0, 0.0, 0.0, 0.0]

    q_set = set(q_terms)
    p_set = set(p_terms)
    overlap = len(q_set & p_set)
    jaccard = overlap / max(1, len(q_set | p_set))
    recall = overlap / max(1, len(q_set))

    # Lightweight BM25-like saturation term
    tf_sum = sum(p_terms.count(t) / (p_terms.count(t) + 1.2) for t in q_set if t in p_set)
    bm25_norm = tf_sum / max(1, len(q_set))

    exact_phrase = 1.0 if clean_text(query).lower() in clean_text(passage).lower() else 0.0
    length_norm = min(1.0, len(p_terms) / 40.0)
    return [round(recall, 4), round(jaccard, 4), round(bm25_norm, 4), round(exact_phrase + 0.1 * length_norm, 4)]


def extract_quality_features(query: str, output_text: str, evidence_count: int) -> list[float]:
    q_terms = set(re.findall(r"[a-z0-9_]{3,}", (query or "").lower()))
    out_clean = clean_text(output_text)
    out_terms = set(re.findall(r"[a-z0-9_]{3,}", out_clean.lower()))

    word_count = len(out_clean.split())
    coverage = len(q_terms & out_terms) / max(1, len(q_terms))
    citations = len(_CITATION_RE.findall(out_clean))
    contradiction_cues = len(_CONTRADICTION_RE.findall(out_clean))
    incomplete_cue = 1.0 if (_INCOMPLETE_RE.match(out_clean) or word_count < 5) else 0.0
    structure_cues = float(out_clean.count(":") + out_clean.count("."))

    return [
        round(min(1.0, math.log1p(word_count) / 5.0), 4),
        round(coverage, 4),
        float(min(5, citations)),
        float(min(5, max(0, evidence_count))),
        float(contradiction_cues),
        incomplete_cue,
        round(min(1.0, structure_cues / 8.0), 4),
    ]
