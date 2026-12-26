"""Source-grounded Context & Citation Builder."""

from __future__ import annotations

from knowledge.schemas import Citation, GroundedAnswer, RetrievalResult


def build_grounded_answer(
    result: RetrievalResult,
    *,
    min_score: float = 0.15,
    max_chars: int = 4000,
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

    inferences = [
        f"Synthesized {len(citations)} source-grounded excerpt(s) using {result.methods_executed}."
    ]
    missing: list[str] = []
    if result.lexical_fallback_used:
        missing.append("Dense neural embeddings unavailable (EMBEDDING_MODEL_NOT_AVAILABLE); lexical BM25 + ML reranker used.")

    return GroundedAnswer(
        query=result.query,
        sufficient_evidence=True,
        supported_facts=supported_facts,
        inferences=inferences,
        missing_information=missing,
        conflicting_evidence=[],
        citations=citations,
        context_text="\n\n".join(ctx_parts),
        methods_executed=result.methods_executed,
        lexical_fallback_used=result.lexical_fallback_used,
    )
