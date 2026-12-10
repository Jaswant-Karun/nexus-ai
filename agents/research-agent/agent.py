"""NEXUS AI — Research Agent (Source-Grounded Synthesis, Fact/Assumption/Analysis Separation & Citation Traceability)."""

from __future__ import annotations

import json
import os
import re
import sys
from typing import Any

from pydantic import BaseModel, Field

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shared.base import BaseSpecializedAgent  # noqa: E402
from shared.contracts import AgentInput, AgentSpec  # noqa: E402
from shared.registry import get_registered_agent  # noqa: E402
from shared.search_engine import (  # noqa: E402
    ExternalSearchRequest,
    NormalizedSearchResult,
    execute_external_search,
    extract_evidence_claims,
    normalize_and_rank_results,
)

SYSTEM = """You are the NEXUS AI Research Agent — a rigorous evidence-grounded researcher.
Synthesize findings ONLY from the provided numbered sources [1], [2], ...
Return valid JSON matching this schema:
{
  "summary": "Markdown summary citing [1], [2]...",
  "retrieved_facts": [{"statement": "...", "citations": [1]}],
  "assumptions": ["explicit assumption or missing evidence note"],
  "model_analysis": "Analytical synthesis, trade-offs, and implications explicitly framed as model interpretation",
  "follow_ups": ["concise follow-up question"]
}
Never invent URLs, publication dates, or citations outside [1..N]."""


class ResearchOutput(BaseModel):
    agent: str = "research-agent"
    topic: str
    depth: str = "standard"
    research: str
    retrieved_facts: list[dict[str, Any]] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    model_analysis: str = ""
    evidence: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    follow_ups: list[str] = Field(default_factory=list)
    source_count: int = 0
    provider_status: str = "workspace"
    tokens_used: int = 0
    model: str = "auto"


def _parse_json_payload(raw: str) -> dict[str, Any] | None:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        loaded = json.loads(text[start : end + 1])
        return loaded if isinstance(loaded, dict) else None
    except json.JSONDecodeError:
        return None


class ResearchAgent(BaseSpecializedAgent):
    agent_type = "research"

    def __init__(
        self,
        model: str | None = None,
        temperature: float | None = None,
        spec: AgentSpec | None = None,
    ) -> None:
        resolved_spec = spec or get_registered_agent("research")
        assert resolved_spec is not None
        super().__init__(spec=resolved_spec, model=model, temperature=temperature)

    def _run_impl(self, req: AgentInput) -> dict[str, Any]:
        srcs: list[dict[str, Any]] = []
        for i, d in enumerate(req.documents or []):
            if d.strip():
                srcs.append({"content": d, "title": f"Provided Source {i + 1}", "provider": "workspace"})
        if not srcs and req.context.strip():
            srcs.append({"content": req.context, "title": "Provided Context", "provider": "workspace"})

        depth = str(req.data.get("depth", "standard"))
        use_external = bool(req.data.get("external_search", True))
        return self.research(req.task, sources=srcs or None, depth=depth, use_external=use_external)

    def research(
        self,
        topic: str,
        sources: list[dict[str, Any]] | None = None,
        depth: str = "standard",
        *,
        use_external: bool = False,
        provider: str = "auto",
    ) -> dict[str, Any]:
        normalized_sources: list[dict[str, Any]] = []
        ext_status = "workspace"

        raw_external: list[dict[str, Any]] = []
        raw_internal: list[dict[str, Any]] = []
        for s in sources or []:
            if s.get("url"):
                raw_external.append(s)
            else:
                raw_internal.append(s)

        if raw_external:
            ext_norm, _, _ = normalize_and_rank_results(topic, raw_external, provider="supplied", top_k=10)
            for r in ext_norm:
                normalized_sources.append(r.model_dump())

        if use_external:
            ext_resp = execute_external_search(ExternalSearchRequest(query=topic, top_k=6, provider=provider))
            ext_status = ext_resp.provider_status
            for r in ext_resp.results:
                normalized_sources.append(r.model_dump())

        for idx, s in enumerate(raw_internal, start=1):
            text = str(s.get("content", s.get("text", ""))).strip()
            if not text:
                continue
            normalized_sources.append(
                {
                    "id": f"doc_{idx}",
                    "citation_index": len(normalized_sources) + 1,
                    "source_type": "document",
                    "title": str(s.get("title") or f"Workspace Source {idx}"),
                    "url": None,
                    "canonical_url": "",
                    "domain": "workspace.local",
                    "snippet": text[:1400],
                    "published_at": s.get("published_at"),
                    "author": s.get("author"),
                    "provider": str(s.get("provider") or "workspace"),
                    "relevance_score": 0.75,
                    "metadata_missing": [] if s.get("published_at") else ["published_at"],
                }
            )

        for idx, item in enumerate(normalized_sources, start=1):
            item["citation_index"] = idx

        # Extract concrete verifiable evidence quotes for every normalized source
        norm_models: list[NormalizedSearchResult] = []
        for item in normalized_sources:
            if item.get("url"):
                norm_models.append(NormalizedSearchResult(**item))
        evidence_claims = [e.model_dump() for e in extract_evidence_claims(topic, norm_models, max_claims=10)]
        for item in normalized_sources:
            if not item.get("url"):
                evidence_claims.append(
                    {
                        "claim_id": f"ev_{item['citation_index']}",
                        "citation_index": item["citation_index"],
                        "source_id": item["id"],
                        "source_title": item["title"],
                        "source_url": "workspace://document",
                        "domain": item["domain"],
                        "published_at": item.get("published_at"),
                        "quote": str(item.get("snippet", ""))[:320],
                        "relevance_score": item.get("relevance_score", 0.7),
                        "matched_terms": [],
                    }
                )

        src_lines: list[str] = []
        for s in normalized_sources[:10]:
            pub_str = s.get("published_at") or "date not reported"
            url_str = s.get("url") or "internal"
            snippet_str = str(s.get("snippet", ""))[:1100]
            src_lines.append(
                f"[{s['citation_index']}] {s['title']} ({s['domain']}, {pub_str}) — {url_str}\n{snippet_str}"
            )
        src_block = "\n\n".join(src_lines)

        depth_inst = {
            "brief": "Provide a concise 2-paragraph evidence-backed synthesis.",
            "standard": "Provide a structured research synthesis.",
            "deep": "Provide an exhaustive technical research brief with trade-offs and gaps.",
        }.get(depth, "Provide a structured research synthesis.")

        msgs: list[dict[str, str]] = [{"role": "system", "content": f"{SYSTEM}\n{depth_inst}"}]
        if src_block:
            msgs.append({"role": "system", "content": f"Verified Sources:\n{src_block}"})
        else:
            msgs.append(
                {
                    "role": "system",
                    "content": "No external or workspace sources were retrieved. State clearly that retrieved_facts is empty and note all statements as unverified assumptions/analysis.",
                }
            )
        msgs.append({"role": "user", "content": f"Research topic: {topic}"})

        self._log("tool.source_synthesizer", f"Synthesizing depth={depth} sources={len(normalized_sources)} ({ext_status})")
        resp = self.llm_chat(msgs)
        parsed = _parse_json_payload(resp.content)

        default_facts = [
            {
                "statement": ev["quote"],
                "citations": [ev["citation_index"]],
            }
            for ev in evidence_claims[:5]
        ]
        default_assumptions: list[str] = []
        missing_dates = [s["citation_index"] for s in normalized_sources if not s.get("published_at")]
        if missing_dates:
            default_assumptions.append(
                f"Publication date was not reported by upstream metadata for source(s): {missing_dates}."
            )
        if not normalized_sources:
            default_assumptions.append("No external or workspace documents were retrieved; analytical framing relies on model priors.")

        if parsed:
            summary_md = str(parsed.get("summary") or resp.content)
            raw_facts = parsed.get("retrieved_facts")
            facts = raw_facts if isinstance(raw_facts, list) and raw_facts else default_facts
            raw_assump = parsed.get("assumptions")
            assumptions = [str(a) for a in raw_assump] if isinstance(raw_assump, list) and raw_assump else default_assumptions
            analysis = str(parsed.get("model_analysis") or "")
            raw_followups = parsed.get("follow_ups")
            follow_ups = [str(q) for q in raw_followups[:5]] if isinstance(raw_followups, list) else []
        else:
            summary_md = resp.content
            facts = default_facts
            assumptions = default_assumptions
            analysis = resp.content
            follow_ups = []

        # Validate every citation index points to an existing source 1..N (traceability guard)
        max_idx = len(normalized_sources)
        sanitized_facts: list[dict[str, Any]] = []
        for f in facts:
            if isinstance(f, dict) and str(f.get("statement", "")).strip():
                valid_cites = [
                    int(c) for c in (f.get("citations") or [])
                    if isinstance(c, (int, float)) and 1 <= int(c) <= max_idx
                ]
                sanitized_facts.append({"statement": str(f["statement"]).strip(), "citations": valid_cites})

        citations = [
            {
                "index": s["citation_index"],
                "id": s["id"],
                "title": s["title"],
                "url": s.get("url"),
                "domain": s["domain"],
                "published_at": s.get("published_at"),
                "author": s.get("author"),
                "provider": s["provider"],
                "relevance_score": s.get("relevance_score", 0.5),
                "metadata_missing": s.get("metadata_missing", []),
            }
            for s in normalized_sources
        ]

        return ResearchOutput(
            topic=topic,
            depth=depth,
            research=summary_md,
            retrieved_facts=sanitized_facts,
            assumptions=assumptions,
            model_analysis=analysis,
            evidence=evidence_claims,
            citations=citations,
            follow_ups=follow_ups,
            source_count=len(citations),
            provider_status=ext_status,
            tokens_used=resp.total_tokens,
            model=resp.model,
        ).model_dump()

    def compare(self, topic: str, item_a: str, item_b: str) -> dict[str, Any]:
        resp = self.llm_chat(
            [{"role": "user", "content": f"Compare '{item_a}' vs '{item_b}' on: {topic}. Include similarities, differences, and verdict."}]
        )
        return {
            "agent": "research-agent",
            "comparison": resp.content,
            "tokens_used": resp.total_tokens,
            "model": resp.model,
        }


def create_agent(spec: AgentSpec | None = None) -> ResearchAgent:
    return ResearchAgent(spec=spec)


def run(topic: str, sources: list[dict[str, Any]] | None = None, depth: str = "standard") -> dict[str, Any]:
    docs = [str(s.get("content", s.get("text", ""))) for s in (sources or [])]
    res = create_agent().execute(AgentInput(task=topic, documents=docs, data={"depth": depth}))
    return res.data if res.success else {"agent": "research-agent", "topic": topic, "research": "", "error": res.error}
