"""NEXUS AI — Knowledge Agent (document-grounded Q&A with strict inline citations)."""

from __future__ import annotations

import os
import re
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402

SYSTEM = """You are the NEXUS AI Knowledge Agent.
Answer questions using ONLY the context documents provided below.
Cite sources inline using [Doc N]. If the provided documents do not answer the question, state clearly what is missing."""


class KnowledgeOutput(BaseModel):
    agent: str = "knowledge-agent"
    question: str
    answer: str
    sources: list[dict[str, Any]] = Field(default_factory=list)
    tokens_used: int = 0
    model: str = "auto"


class KnowledgeAgent(BaseSpecializedAgent):
    agent_type = "knowledge"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("knowledge")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        docs = list(req.documents or [])
        if not docs and req.context:
            docs = [req.context]
        elif not docs and req.data:
            docs = [str(v) for v in req.data.values()]
        return self.answer(req.task, docs)

    def answer(
        self,
        question: str,
        documents: list[str],
        metadata: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        if not documents:
            return KnowledgeOutput(
                question=question,
                answer="No grounded documents were provided to answer this query.",
                sources=[],
            ).model_dump()

        ctx_parts: list[str] = []
        for i, doc in enumerate(documents[:10]):
            meta = metadata[i] if metadata and i < len(metadata) else {}
            title = meta.get("title", f"Document {i + 1}")
            ctx_parts.append(f"[Doc {i + 1}] {title}\n{doc[:2000]}")
        context = "\n\n".join(ctx_parts)

        self._log("tool.citation_extractor", f"Querying {len(ctx_parts)} documents")
        resp = self.llm_chat(
            [
                {"role": "system", "content": SYSTEM},
                {"role": "system", "content": f"Context:\n{context}"},
                {"role": "user", "content": question},
            ]
        )

        cited = sorted({int(m) for m in re.findall(r"\[Doc (\d+)\]", resp.content)})
        sources = [
            {
                "doc_number": n,
                "title": (
                    metadata[n - 1].get("title", f"Doc {n}")
                    if metadata and n - 1 < len(metadata)
                    else f"Doc {n}"
                ),
            }
            for n in cited
            if 0 < n <= len(documents)
        ]
        return KnowledgeOutput(
            question=question,
            answer=resp.content,
            sources=sources,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def summarise_knowledge_base(self, documents: list[str], topic: str = "") -> dict[str, Any]:
        combined = "\n\n---\n\n".join(doc[:800] for doc in documents[:8])
        focus = f" Focus on: {topic}." if topic else ""
        resp = self.llm_chat(
            [{"role": "user", "content": f"Summarize these knowledge base documents concisely.{focus}\n\n{combined}"}]
        )
        return {
            "agent": "knowledge-agent",
            "summary": resp.content,
            "doc_count": len(documents),
            "tokens_used": resp.total_tokens,
            "model": resp.model,
        }


def create_agent(spec: AgentSpec | None = None) -> KnowledgeAgent:
    return KnowledgeAgent(spec=spec)


def run(question: str, documents: list[str] | None = None) -> dict[str, Any]:
    res = create_agent().execute(AgentInput(task=question, documents=documents or []))
    return res.data if res.success else {"agent": "knowledge-agent", "question": question, "answer": "", "sources": [], "error": res.error}
