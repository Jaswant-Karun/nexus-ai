"""Source-grounded Context & Citation Builder with optional Local LLM synthesis."""

from __future__ import annotations

import re
from typing import Any

from knowledge.schemas import Citation, GroundedAnswer, RetrievalResult

_CIT_RE = re.compile(r"\[(\d+)\]")


def _validate_citations_in_text(text: str, max_idx: int) -> bool:
    for m in _CIT_RE.finditer(text or ""):
        idx = int(m.group(1))
        if idx < 1 or idx > max_idx:
            return False
    return True


def build_grounded_answer(
    result: RetrievalResult,
    *,
    min_score: float = 0.28,
    max_chars: int = 4000,
    use_local_llm: bool = False,
    local_engine: Any | None = None,
) -> GroundedAnswer:
    seen_text: set[str] = set()
    citations: list[Citation] = []
    supported_facts: list[str] = []
    ctx_parts: list[str] = []
    total_chars = 0

    for hit in result.hits:
        if hit.score < min_score:
            continue
        norm = " ".join(hit.content.lower().split())
        if norm in seen_text:
            continue
        seen_text.add(norm)

        if total_chars + len(hit.content) > max_chars and citations:
            break

        citations.append(
            Citation(
                document_name=hit.document_name,
                document_id=hit.document_id,
                chunk_id=hit.chunk_id,
                page_number=hit.page_number,
                section_heading=hit.section_heading,
                excerpt=hit.content[:280],
            )
        )
        supported_facts.append(f"[{len(citations)}] {hit.content[:320]}")
        loc = f"page {hit.page_number}" if hit.page_number else (hit.section_heading or "body")
        ctx_parts.append(f"[{len(citations)} | {hit.document_name} ({loc})]: {hit.content}")
        total_chars += len(hit.content)

    if not citations:
        return GroundedAnswer(
            query=result.query,
            sufficient_evidence=False,
            answer="Insufficient verified evidence in the local knowledge base to answer this query.",
            generation_model=None,
            generation_used=False,
            supported_facts=[],
            inferences=[],
            missing_information=[
                "The local knowledge base does not contain sufficient verified evidence for this query."
            ],
            conflicting_evidence=[],
            citations=[],
            context_text="",
            methods_executed=result.methods_executed,
            lexical_fallback_used=result.lexical_fallback_used,
        )

    context_text = "\n\n".join(ctx_parts)
    inferences = [
        f"Synthesized {len(citations)} source-grounded excerpt(s) using {result.methods_executed}."
    ]
    missing: list[str] = []
    if result.lexical_fallback_used:
        missing.append(
            result.limitation_note
            or "Dense neural retrieval unavailable; lexical BM25 + ML reranker used."
        )

    answer_text = " ".join(supported_facts[:2])
    gen_model: str | None = None
    gen_used = False

    if use_local_llm:
        try:
            eng = local_engine
            if eng is None:
                from local_engine.engine import get_local_engine

                eng = get_local_engine()
            bounded_ctx = context_text[:2400]
            prompt = (
                f"Question: {result.query}\n\n"
                f"Evidence Context:\n{bounded_ctx}\n\n"
                "Respond ONLY using the numbered evidence above. Cite sources as [1], [2], etc. "
                "Do not invent facts or citations. Return JSON with keys: "
                '{"answer": string, "inferences": [string], "missing_information": [string]}.'
            )
            resp = eng.generate_structured(
                [
                    {"role": "system", "content": "You are a strict evidence-grounded RAG synthesizer. Never fabricate citations."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
                max_tokens=220,
                timeout_s=30.0,
            )
            parsed = resp.parsed_json if isinstance(resp.parsed_json, dict) else {}
            candidate_ans = str(parsed.get("answer") or resp.content or "").strip()
            if candidate_ans and _validate_citations_in_text(candidate_ans, len(citations)):
                answer_text = candidate_ans
                gen_model = resp.model_id
                gen_used = True
                if isinstance(parsed.get("inferences"), list) and parsed["inferences"]:
                    inferences = [str(x) for x in parsed["inferences"][:4]]
                if isinstance(parsed.get("missing_information"), list):
                    for item in parsed["missing_information"][:3]:
                        if str(item).strip() and str(item) not in missing:
                            missing.append(str(item))
            else:
                missing.append("Local LLM output failed citation validation; deterministic evidence summary returned.")
        except Exception as exc:
            missing.append(f"Local LLM synthesis skipped ({exc}); deterministic evidence summary returned.")

    return GroundedAnswer(
        query=result.query,
        sufficient_evidence=True,
        answer=answer_text,
        generation_model=gen_model,
        generation_used=gen_used,
        supported_facts=supported_facts,
        inferences=inferences,
        missing_information=missing,
        conflicting_evidence=[],
        citations=citations,
        context_text=context_text,
        methods_executed=result.methods_executed,
        lexical_fallback_used=result.lexical_fallback_used,
    )
