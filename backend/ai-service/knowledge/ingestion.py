"""Secure document validation and text extraction for PDF, DOCX, TXT, MD, JSON, CSV."""

from __future__ import annotations

import csv
import hashlib
import io
import json
from pathlib import Path
from typing import Any

from knowledge.schemas import FileType

MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB limit

ALLOWED_EXTENSIONS: dict[str, FileType] = {
    ".pdf": "pdf",
    ".docx": "docx",
    ".txt": "txt",
    ".md": "md",
    ".markdown": "md",
    ".json": "json",
    ".csv": "csv",
}


class DocumentIngestionError(ValueError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def sanitize_filename(filename: str) -> str:
    clean = Path(filename or "").name.strip()
    if not clean or ".." in filename or "/" in filename or "\\" in filename:
        # Allow Path.name if safe, reject explicit traversal attempts
        if ".." in (filename or ""):
            raise DocumentIngestionError("INVALID_FILENAME", "Path traversal detected in filename.")
    if not clean:
        raise DocumentIngestionError("INVALID_FILENAME", "Filename is required.")
    return clean


def validate_file(filename: str, content: bytes) -> FileType:
    clean = sanitize_filename(filename)
    if not content:
        raise DocumentIngestionError("EMPTY_FILE", "Uploaded file is empty.")
    if len(content) > MAX_FILE_BYTES:
        raise DocumentIngestionError("FILE_TOO_LARGE", f"File exceeds maximum size of {MAX_FILE_BYTES} bytes.")

    ext = Path(clean).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise DocumentIngestionError(
            "UNSUPPORTED_FILE_TYPE",
            f"Unsupported extension '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS.keys())}",
        )
    ftype = ALLOWED_EXTENSIONS[ext]

    # Basic magic-byte validation for binary formats
    if ftype == "pdf" and not content.lstrip().startswith(b"%PDF-"):
        raise DocumentIngestionError("INVALID_FILE_CONTENT", "File has .pdf extension but invalid PDF header.")
    if ftype == "docx" and not content.startswith(b"PK"):
        raise DocumentIngestionError("INVALID_FILE_CONTENT", "File has .docx extension but invalid ZIP/DOCX header.")

    return ftype


def compute_checksum(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def normalize_text(raw: str) -> str:
    lines = [" ".join(line.split()) for line in (raw or "").replace("\r\n", "\n").split("\n")]
    return "\n".join(line for line in lines if line).strip()


def extract_segments(ftype: FileType, content: bytes) -> list[dict[str, Any]]:
    """Extract normalized text segments preserving page_number or section_heading."""
    try:
        if ftype == "pdf":
            from pypdf import PdfReader

            reader = PdfReader(io.BytesIO(content))
            segments: list[dict[str, Any]] = []
            for idx, page in enumerate(reader.pages, start=1):
                txt = normalize_text(page.extract_text() or "")
                if txt:
                    segments.append({"text": txt, "page_number": idx, "section_heading": None})
            return segments

        if ftype == "docx":
            import docx

            doc = docx.Document(io.BytesIO(content))
            segments = []
            current_heading: str | None = None
            buf: list[str] = []
            for para in doc.paragraphs:
                text = normalize_text(para.text)
                if not text:
                    continue
                style_name = (para.style.name if para.style else "") or ""
                if style_name.lower().startswith("heading"):
                    if buf:
                        segments.append({"text": "\n".join(buf), "page_number": None, "section_heading": current_heading})
                        buf = []
                    current_heading = text[:120]
                else:
                    buf.append(text)
            if buf:
                segments.append({"text": "\n".join(buf), "page_number": None, "section_heading": current_heading})
            return segments

        if ftype in {"txt", "md"}:
            decoded = content.decode("utf-8", errors="replace")
            if ftype == "txt":
                norm = normalize_text(decoded)
                return [{"text": norm, "page_number": None, "section_heading": None}] if norm else []

            segments = []
            current_heading = None
            buf = []
            for line in decoded.replace("\r\n", "\n").split("\n"):
                stripped = line.strip()
                if stripped.startswith("#"):
                    if buf:
                        segments.append({"text": "\n".join(buf), "page_number": None, "section_heading": current_heading})
                        buf = []
                    current_heading = stripped.lstrip("#").strip()[:120]
                elif stripped:
                    buf.append(" ".join(stripped.split()))
            if buf:
                segments.append({"text": "\n".join(buf), "page_number": None, "section_heading": current_heading})
            return segments

        if ftype == "json":
            parsed = json.loads(content.decode("utf-8"))
            pretty = json.dumps(parsed, indent=2, ensure_ascii=False)
            return [{"text": pretty, "page_number": None, "section_heading": "json_root"}]

        if ftype == "csv":
            decoded = content.decode("utf-8", errors="replace")
            reader = csv.reader(io.StringIO(decoded))
            rows = [", ".join(cell.strip() for cell in row) for row in reader if any(c.strip() for c in row)]
            if not rows:
                return []
            return [{"text": "\n".join(rows), "page_number": None, "section_heading": "csv_table"}]

    except DocumentIngestionError:
        raise
    except Exception as exc:
        raise DocumentIngestionError("EXTRACTION_FAILED", f"Failed to parse {ftype} document: {exc}") from exc

    return []
