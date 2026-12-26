"""Configurable structure-aware, paragraph, overlap, and fixed-size chunker."""

from __future__ import annotations

import hashlib
import re
from typing import Any

from knowledge.schemas import ChunkStrategy, KnowledgeChunk

_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def _checksum(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def chunk_segments(
    *,
    document_id: str,
    organization_id: str,
    filename: str,
    segments: list[dict[str, Any]],
    strategy: ChunkStrategy = "structure",
    chunk_size: int = 800,
    chunk_overlap: int = 120,
) -> list[KnowledgeChunk]:
    chunk_size = max(100, chunk_size)
    chunk_overlap = max(0, min(chunk_overlap, chunk_size // 2))

    chunks: list[KnowledgeChunk] = []
    idx = 0

    for seg in segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        page_num = seg.get("page_number")
        heading = seg.get("section_heading")

        pieces: list[str] = []
        if strategy == "fixed":
            for start in range(0, len(text), chunk_size):
                pieces.append(text[start : start + chunk_size])
        elif strategy == "overlap":
            step = max(1, chunk_size - chunk_overlap)
            for start in range(0, len(text), step):
                part = text[start : start + chunk_size]
                pieces.append(part)
                if start + chunk_size >= len(text):
                    break
        elif strategy == "paragraph":
            for para in text.split("\n"):
                p = para.strip()
                if not p:
                    continue
                if len(p) <= chunk_size:
                    pieces.append(p)
                else:
                    step = max(1, chunk_size - chunk_overlap)
                    for start in range(0, len(p), step):
                        pieces.append(p[start : start + chunk_size])
                        if start + chunk_size >= len(p):
                            break
        else:
            # Structure/sentence-aware chunking
            sentences = _SENTENCE_SPLIT.split(text)
            buf = ""
            for sent in sentences:
                s = sent.strip()
                if not s:
                    continue
                if len(buf) + len(s) + 1 <= chunk_size:
                    buf = f"{buf} {s}".strip()
                else:
                    if buf:
                        pieces.append(buf)
                    if len(s) <= chunk_size:
                        buf = s
                    else:
                        step = max(1, chunk_size - chunk_overlap)
                        for start in range(0, len(s), step):
                            pieces.append(s[start : start + chunk_size])
                            if start + chunk_size >= len(s):
                                break
                        buf = ""
            if buf:
                pieces.append(buf)

        for piece in pieces:
            cleaned = piece.strip()
            if not cleaned:
                continue
            chunks.append(
                KnowledgeChunk(
                    document_id=document_id,
                    organization_id=organization_id,
                    chunk_index=idx,
                    content=cleaned,
                    page_number=page_num,
                    section_heading=heading,
                    source_metadata={
                        "document_name": filename,
                        "page_number": page_num,
                        "section_heading": heading,
                    },
                    content_checksum=_checksum(cleaned),
                )
            )
            idx += 1

    return chunks
