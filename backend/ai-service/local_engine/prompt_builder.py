"""Prompt normalization and JSON instruction augmentation for local models."""

from __future__ import annotations


def normalize_messages(
    messages: list[dict[str, str]],
    *,
    require_json: bool = False,
) -> list[dict[str, str]]:
    normalized: list[dict[str, str]] = []
    for m in messages:
        role = (m.get("role") or "user").strip().lower()
        if role not in {"system", "user", "assistant"}:
            role = "user"
        content = (m.get("content") or "").strip()
        if content:
            normalized.append({"role": role, "content": content})

    if not normalized:
        normalized.append({"role": "user", "content": "Hello"})

    if require_json:
        json_instruction = "Respond ONLY with valid JSON. Do not include markdown fences or extra prose."
        if normalized[0]["role"] == "system":
            normalized[0] = {
                "role": "system",
                "content": f"{normalized[0]['content']}\n\n{json_instruction}",
            }
        else:
            normalized.insert(0, {"role": "system", "content": json_instruction})

    return normalized
