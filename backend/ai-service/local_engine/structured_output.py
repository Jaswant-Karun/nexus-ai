"""Structured JSON extraction and validation for local model outputs."""

from __future__ import annotations

import json
import re
from typing import Any

from local_engine.exceptions import LocalEngineError


def extract_json_object(raw_text: str) -> dict[str, Any] | list[Any]:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)

    try:
        parsed = json.loads(text)
        if isinstance(parsed, (dict, list)):
            return parsed
    except json.JSONDecodeError:
        pass

    # Try locating first JSON object/array span
    for open_ch, close_ch in (("{", "}"), ("[", "]")):
        start = text.find(open_ch)
        end = text.rfind(close_ch)
        if start != -1 and end > start:
            try:
                parsed = json.loads(text[start : end + 1])
                if isinstance(parsed, (dict, list)):
                    return parsed
            except json.JSONDecodeError:
                continue

    raise LocalEngineError(
        "INFERENCE_FAILED",
        "Local model output was not valid JSON after formatting retry.",
        status_code=502,
    )
