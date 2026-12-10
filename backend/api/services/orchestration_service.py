"""
NEXUS AI — Adaptive Workflow Synthesis Engine (AWSE) v2.

Implements the complete 20-step adaptive multi-agent pipeline:
1.  Accept complex problem + optional context/documents/clarifications
2.  Identify objective
3.  Extract constraints and expected outcomes
4.  Classify domain
5.  Estimate task complexity
6.  Identify missing information
7.  Determine clarification need & generate targeted questions
8.  Select active specialized agents from the live Agent Registry
9.  Select tools & models dynamically from registry capabilities
10. Determine RAG, Memory, and External Search requirements
11. Synthesize task-specific workflow DAG (Planner-backed or structured fallback)
12. Resolve node dependencies & validate acyclicity
13. Schedule sequential stages vs parallel sibling fan-outs
14. Execute real specialized agents via Agent Registry / AI Service
15. Track live execution status, duration, tokens, and outputs
16. Retry recoverable failures with bounded backoff & timeout control
17. Run Critic & Validator agents when selected
18. Synthesize explainable final outcome & structured SolutionReport (zero hardcoded pricing)
19. Generate transparent ExplainabilityMetadata & basis-grounded ConfidenceAssessment
20. Persist plan, execution trace, cancellation state, and report in SQLite
"""

from __future__ import annotations

import json
import logging
import os
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

import httpx

# Append agents/ and backend/ai-service/ at END of sys.path so backend/api `schemas.*`
# and `services.*` retain priority while `shared.*` and `providers.*` remain importable.
_REPO_ROOT = Path(__file__).resolve().parents[3]
_AGENTS_DIR = _REPO_ROOT / "agents"
_AI_SERVICE_DIR = _REPO_ROOT / "backend" / "ai-service"
for _extra in (str(_AGENTS_DIR), str(_AI_SERVICE_DIR)):
    if _extra not in sys.path:
        sys.path.append(_extra)

from providers.client import complete_json  # noqa: E402
from shared.contracts import AgentInput  # noqa: E402
from shared.registry import execute_registered_agent, list_registered_agents  # noqa: E402

from schemas.orchestration import (  # noqa: E402
    AgentStep,
    AwseExecutionSummary,
    ConfidenceAssessment,
    CostAssessment,
    CriticSummary,
    EvidenceItem,
    ExplainabilityMetadata,
    OrchestrationRequest,
    OrchestrationResponse,
    ProblemUnderstanding,
    QualityControlReport,
    RecommendationSummary,
    SelectedAgentPlan,
    SolutionReport,
    ValidationSummary,
    WorkflowExecutionState,
    WorkflowNode,
)
from services.awse_store import (  # noqa: E402
    get_awse_execution,
    is_execution_cancelled,
    list_awse_executions,
    mark_cancelled,
    save_awse_execution,
)
from services.memory_service import search_memories, store_memory  # noqa: E402
from services.rag_service import search_documents  # noqa: E402

logger = logging.getLogger("nexus.awse")


# ── Helpers ───────────────────────────────────────────────────────────────────

def _parse_json_dict(raw: str) -> dict[str, Any] | None:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        return None
    try:
        parsed = json.loads(text[start:end + 1])
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        return None


def _registry_map() -> dict[str, dict[str, Any]]:
    specs = list_registered_agents(include_metrics=False)
    return {str(s["type"]): s for s in specs}


def _classify_domain_deterministic(problem: str) -> str:
    lowered = problem.lower()
    domain_rules: tuple[tuple[str, tuple[str, ...]], ...] = (
        ("agriculture", ("farmer", "farming", "irrigation", "crop", "soil", "harvest", "drip", "livestock")),
        ("healthcare", ("health", "hospital", "patient", "clinical", "telemedicine", "triage", "medical", "diagnosis")),
        ("cybersecurity", ("security", "hmac", "vulnerability", "jwt", "oauth", "penetration", "compliance", "audit", "soc2", "encryption")),
        ("data_analytics", ("kpi", "anomaly", "anomalies", "sql", "cohort", "retention", "metrics", "forecast", "dataset", "revenue", "churn")),
        ("software_engineering", ("code", "api", "fastapi", "typescript", "react", "refactor", "debug", "microservice", "kubernetes", "software", "app", "website", "saas", "aws", "azure")),
        ("finance", ("budget", "investment", "invoice", "cashflow", "portfolio", "pricing model", "roi", "financial")),
        ("education", ("student", "school", "curriculum", "learning", "course", "tutoring", "university")),
        ("energy_climate", ("solar", "microgrid", "battery", "grid", "renewable", "energy", "emission")),
        ("knowledge_research", ("summarize", "summary", "document", "policy", "literature", "paper", "notes", "retrieve")),
    )
    for domain, keywords in domain_rules:
        if any(kw in lowered for kw in keywords):
            return domain
    return "general_strategy"


def _estimate_complexity_deterministic(problem: str, domain: str) -> Literal["low", "medium", "high"]:
    lowered = problem.lower()
    words = len(problem.split())
    clauses = problem.count(",") + problem.count(";") + problem.count(" and ")
    high_signals = ("architecture", "platform", "system", "compare", "multi-", "offline", "end-to-end", "deploy", "trade-off", "compliance")
    low_signals = ("summarize", "summary", "bullet", "translate", "define", "rewrite", "explain briefly")

    if words <= 18 and any(sig in lowered for sig in low_signals) and clauses <= 1:
        return "low"
    if words >= 25 or clauses >= 2 or sum(1 for sig in high_signals if sig in lowered) >= 2:
        return "high"
    if domain in {"agriculture", "healthcare", "software_engineering", "energy_climate"} and words >= 12:
        return "high" if any(sig in lowered for sig in high_signals) else "medium"
    return "medium" if words >= 12 else "low"


def _extract_constraints_and_outcomes(problem: str, context: str | None) -> tuple[list[str], list[str], list[str], bool, list[str]]:
    combined = f"{problem} {context or ''}".lower()
    constraints: list[str] = []
    if any(w in combined for w in ("low-cost", "low cost", "budget", "cheap", "affordable")):
        constraints.append("Cost-constrained / low budget optimization")
    if any(w in combined for w in ("offline", "low-bandwidth", "rural", "edge", "2g")):
        constraints.append("Resilient offline or low-bandwidth operation required")
    if any(w in combined for w in ("security", "hmac", "rbac", "compliance", "hipaa", "gdpr", "safe")):
        constraints.append("Security, privacy, and compliance verification required")
    if any(w in combined for w in ("real-time", "latency", "fast", "under ")):
        constraints.append("Strict latency or word/time budget limits")
    if not constraints:
        constraints.append("Practical feasibility and verifiable output quality")

    outcomes: list[str] = []
    if any(w in combined for w in ("code", "refactor", "endpoint", "function", "pytest", "test")):
        outcomes.append("Production-ready implementation with verification tests")
    if any(w in combined for w in ("sql", "query", "anomaly", "kpi", "metrics", "chart")):
        outcomes.append("Quantitative analysis, anomaly insights, and actionable KPI summary")
    if any(w in combined for w in ("summarize", "bullet", "digest")):
        outcomes.append("Concise summary retaining critical facts")
    if any(w in combined for w in ("compare", "choose", "recommend", "vs")):
        outcomes.append("Ranked comparison of alternatives with clear trade-offs")
    if any(w in combined for w in ("plan", "build", "develop", "design", "system", "platform", "report")):
        outcomes.append("Executable phased implementation plan and risk checklist")
    if not outcomes:
        outcomes.append("Structured, evidence-grounded recommendation")

    missing: list[str] = []
    questions: list[str] = []
    if any(w in combined for w in ("budget", "low-cost", "low cost", "cost")) and not re.search(r"(\$|usd|inr|eur|\d+\s*(k|dollars|rupees))", combined):
        missing.append("Target numeric budget ceiling or unit-cost cap")
        questions.append("What is your target total or per-unit budget ceiling (including currency)?")
    if any(w in combined for w in ("scale", "farmer", "clinic", "village", "platform", "system", "users")) and not re.search(r"\b\d+\b", combined):
        missing.append("Target scale (user count, site size, or throughput volume)")
        questions.append("What expected scale or number of sites/users should the solution support initially?")
    if any(w in combined for w in ("compare", "deploy", "architecture")) and not any(w in combined for w in ("region", "latency", "team", "compliance")):
        missing.append("Operational region, team constraints, or compliance boundaries")
        questions.append("Are there specific geographic regions, cloud providers, or compliance standards required?")

    clarification_needed = len(missing) >= 2 and not context
    return constraints, outcomes, missing, clarification_needed, questions


def _understand_problem(request: OrchestrationRequest) -> ProblemUnderstanding:
    """Steps 2-7: Objective, constraints, outcomes, domain, complexity, missing info, clarifications."""
    problem = request.problem.strip()
    det_domain = _classify_domain_deterministic(problem)
    det_complexity = _estimate_complexity_deterministic(problem, det_domain)
    det_constraints, det_outcomes, det_missing, det_clarify, det_questions = _extract_constraints_and_outcomes(
        problem, request.context
    )

    # Apply clarification penalty clearing if user supplied clarifications
    if request.clarifications:
        det_clarify = False

    sys_prompt = (
        "You are NEXUS AWSE Problem Analyzer. Extract structured problem metadata without chain-of-thought. "
        "Return ONLY valid JSON matching:\n"
        '{"objective": str, "constraints": [str], "expected_outcomes": [str], "domain": str, '
        '"complexity": "low|medium|high", "missing_information": [str], '
        '"clarification_needed": bool, "clarification_questions": [str]}'
    )
    user_msg = f"Problem: {problem}"
    if request.context:
        user_msg += f"\nContext: {request.context}"
    if request.clarifications:
        user_msg += f"\nUser Clarifications: {json.dumps(request.clarifications)}"

    try:
        parsed, _resp = complete_json(
            [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_msg}],
            model=request.model or "auto",
            temperature=0.1,
            max_tokens=700,
            task_type="planning",
            timeout_s=15.0,
        )
        if isinstance(parsed, dict) and parsed.get("objective"):
            raw_comp = str(parsed.get("complexity", det_complexity)).lower()
            comp: Literal["low", "medium", "high"] = (
                raw_comp if raw_comp in ("low", "medium", "high") else det_complexity  # type: ignore[assignment]
            )
            return ProblemUnderstanding(
                objective=str(parsed["objective"]).strip(),
                constraints=[str(x) for x in parsed.get("constraints", det_constraints) if str(x).strip()] or det_constraints,
                expected_outcomes=[str(x) for x in parsed.get("expected_outcomes", det_outcomes) if str(x).strip()] or det_outcomes,
                domain=str(parsed.get("domain") or det_domain).strip().lower().replace(" ", "_"),
                complexity=comp,
                missing_information=[str(x) for x in parsed.get("missing_information", det_missing) if str(x).strip()],
                clarification_needed=bool(parsed.get("clarification_needed", det_clarify)) and not bool(request.clarifications),
                clarification_questions=[str(x) for x in parsed.get("clarification_questions", det_questions) if str(x).strip()],
            )
    except Exception as exc:
        logger.debug("Using deterministic problem understanding parser (%s)", exc)

    objective = problem if len(problem) <= 140 else problem[:137].rstrip() + "..."
    return ProblemUnderstanding(
        objective=objective,
        constraints=det_constraints,
        expected_outcomes=det_outcomes,
        domain=det_domain,
        complexity=det_complexity,
        missing_information=det_missing,
        clarification_needed=det_clarify,
        clarification_questions=det_questions,
    )


def _select_agents_and_capabilities(
    request: OrchestrationRequest,
    understanding: ProblemUnderstanding,
    registry: dict[str, dict[str, Any]],
) -> tuple[list[SelectedAgentPlan], dict[str, bool], list[str]]:
    """Steps 8-10: Dynamically select specialized agents, tools, models, and RAG/Memory/Search flags."""
    lowered = f"{request.problem} {request.context or ''}".lower()
    has_docs = bool(request.documents)
    has_series_or_numbers = bool(re.search(r"\[\s*\d+(?:\s*,\s*\d+)+\s*\]", lowered))

    rag_required = has_docs or any(
        kw in lowered
        for kw in ("document", "knowledge", "policy", "compare", "research", "evidence", "sources", "rag", "guidelines")
    )
    memory_required = any(
        kw in lowered for kw in ("previous", "remember", "memory", "history", "continue", "my project", "earlier")
    )
    external_search_required = any(
        kw in lowered for kw in ("research", "compare", "latest", "benchmark", "market", "alternatives", "search")
    ) or (understanding.domain in {"agriculture", "healthcare", "energy_climate"} and understanding.complexity == "high")

    wants_code = any(
        kw in lowered
        for kw in ("code", "python", "typescript", "fastapi", "refactor", "debug", "endpoint", "hmac", "pytest", "function", "bug")
    )
    wants_analytics = has_series_or_numbers or any(
        kw in lowered for kw in ("kpi", "anomaly", "anomalies", "sql", "cohort", "retention", "metrics", "analytics", "churn", "forecast")
    )
    wants_summary = any(kw in lowered for kw in ("summarize", "summary", "bullet", "compress", "digest", "tldr"))
    wants_recommendation = any(kw in lowered for kw in ("recommend", "compare", "choose", "best", "select", "rank", "vs"))
    wants_report = understanding.complexity == "high" or any(
        kw in lowered for kw in ("report", "plan", "architecture", "system", "platform", "build", "develop", "design")
    )
    is_simple_summary = wants_summary and understanding.complexity == "low" and not wants_code and not wants_analytics

    selected: list[SelectedAgentPlan] = []

    def add_agent(agent_type: str, reason: str, group: int) -> None:
        spec = registry.get(agent_type)
        if not spec or not spec.get("enabled", True):
            return
        if any(a.agent_type == agent_type for a in selected):
            return
        tools = [str(t["name"]) for t in spec.get("tools", []) if isinstance(t, dict)]
        model = (
            request.model
            if request.model and request.model != "auto"
            else str(spec.get("model_requirements", {}).get("default_model", "auto"))
        )
        selected.append(
            SelectedAgentPlan(
                agent_type=agent_type,
                name=str(spec.get("name", agent_type)),
                reason=reason,
                tools=tools,
                model=model,
                permissions=[str(p) for p in spec.get("permissions", [])],
                parallel_group=group,
            )
        )

    if is_simple_summary:
        add_agent("summarizer", "Task requires concise compression of provided text into structured points.", 0)
        add_agent("validator", "Verify summary faithfulness and word-count compliance.", 1)
    else:
        if understanding.complexity in {"medium", "high"} or wants_report:
            add_agent("planner", f"Decompose {understanding.complexity}-complexity {understanding.domain} goal into ordered stages.", 0)

        # Group 1: Information gathering (parallelizable)
        if external_search_required or understanding.domain in {"agriculture", "healthcare", "energy_climate"}:
            add_agent("research", f"Gather domain evidence, constraints, and trade-offs for {understanding.domain}.", 1)
        if rag_required:
            if has_docs or "search" in lowered or "find" in lowered or "policy" in lowered:
                add_agent("search", "Perform BM25 passage ranking across provided or retrieved documents.", 1)
            if has_docs or understanding.complexity == "high" or "policy" in lowered:
                add_agent("knowledge", "Synthesize document-grounded citations and domain relationships.", 1)
        if memory_required:
            add_agent("memory", "Recall relevant session or prior project context from persistent memory.", 1)

        # Group 2: Domain specialist execution (parallelizable across distinct workers)
        if wants_analytics:
            add_agent("analytics", "Compute KPI statistics, detect numeric anomalies, or synthesize SQL.", 2)
        if wants_code:
            add_agent("code", "Generate, refactor, or review implementation code and automated tests.", 2)
        if wants_summary:
            add_agent("summarizer", "Condense retrieved findings into bounded concise points.", 2)

        # Group 3: Synthesis / comparison
        if understanding.complexity == "high" or wants_recommendation or not (wants_code or wants_analytics or wants_summary):
            add_agent("reasoning", "Evaluate trade-offs and constraints explicitly via structured reasoning.", 3)
        if wants_recommendation or understanding.complexity == "high":
            add_agent("recommendation", "Rank candidate approaches with grounded rationale.", 3)

        # Group 4: Verification (parallelizable between Critic & Validator)
        if wants_code or understanding.complexity == "high" or wants_recommendation:
            add_agent("critic", "Score solution quality on accuracy, feasibility, safety, and actionability.", 4)
        add_agent("validator", "Run final verification for completeness, safety, and schema/constraint adherence.", 4)

        # Group 5: Final executive report if requested or high complexity
        if wants_report:
            add_agent("report", "Compile structured Markdown report and cost/risk synthesis.", 5)

    # Guarantee at least one specialist + validator if registry filters trimmed everything
    if not selected:
        add_agent("reasoning", "Analyze task using general structured reasoning.", 0)
        add_agent("validator", "Verify completeness and safety of output.", 1)

    selected_tools = sorted({tool for agent in selected for tool in agent.tools})
    retrieval_flags = {
        "rag_required": rag_required,
        "memory_required": memory_required,
        "external_search_required": external_search_required,
    }
    return selected, retrieval_flags, selected_tools


def _build_node_task(
    agent_type: str,
    request: OrchestrationRequest,
    understanding: ProblemUnderstanding,
) -> str:
    base = request.problem.strip()
    if agent_type == "planner":
        return f"Decompose objective into actionable DAG steps: {understanding.objective}"
    if agent_type == "research":
        return f"Research domain constraints, operational realities, and key trade-offs for: {base}"
    if agent_type == "search":
        return f"Search and rank relevant evidence passages for: {base}"
    if agent_type == "knowledge":
        return f"Extract strictly grounded facts and inline citations for: {base}"
    if agent_type == "memory":
        return f"Recall any prior project facts or user preferences related to: {base}"
    if agent_type == "analytics":
        return f"Perform quantitative metric, anomaly, or SQL analysis for: {base}"
    if agent_type == "code":
        return f"Design, refactor, or implement production code and tests for: {base}"
    if agent_type == "summarizer":
        return f"Synthesize concise summary preserving key constraints for: {base}"
    if agent_type == "reasoning":
        return f"Evaluate competing architectures/options and trade-offs for: {base}"
    if agent_type == "recommendation":
        return f"Recommend the strongest practical option with clear rationale for: {base}"
    if agent_type == "critic":
        return f"Critique proposed direction for cost, feasibility, gaps, and safety risks: {base}"
    if agent_type == "validator":
        return f"Validate completeness against constraints ({'; '.join(understanding.constraints)}): {base}"
    if agent_type == "report":
        return f"Executive Solution Report: {understanding.objective}"
    return base


def _synthesize_dag(
    request: OrchestrationRequest,
    understanding: ProblemUnderstanding,
    selected_agents: list[SelectedAgentPlan],
) -> tuple[list[WorkflowNode], list[dict[str, str]], list[list[str]]]:
    """Steps 11-13: Generate task-specific DAG, dependencies, and parallel/sequential stages."""
    groups: dict[int, list[SelectedAgentPlan]] = {}
    for item in selected_agents:
        groups.setdefault(item.parallel_group, []).append(item)

    sorted_group_keys = sorted(groups.keys())
    nodes: list[WorkflowNode] = []
    edges: list[dict[str, str]] = []
    parallel_stages: list[list[str]] = []

    prev_stage_node_ids: list[str] = []
    node_idx = 0

    for stage_num, gkey in enumerate(sorted_group_keys):
        stage_agents = groups[gkey]
        force_seq = request.execution_mode == "sequential"
        stage_node_ids: list[str] = []

        if force_seq:
            for a in stage_agents:
                node_idx += 1
                nid = f"node-{node_idx}"
                deps = list(prev_stage_node_ids)
                kind = _node_kind_for(a.agent_type)
                nodes.append(
                    WorkflowNode(
                        id=nid,
                        name=a.name,
                        kind=kind,
                        agent_type=a.agent_type,
                        task=_build_node_task(a.agent_type, request, understanding),
                        status="planned",
                        depends_on=deps,
                        tools=a.tools,
                        model=a.model,
                        execution_mode="sequential",
                        stage=len(parallel_stages),
                    )
                )
                for d in deps:
                    edges.append({"from": d, "to": nid, "reason": "sequential stage dependency"})
                parallel_stages.append([nid])
                prev_stage_node_ids = [nid]
        else:
            exec_mode: Literal["sequential", "parallel"] = "parallel" if len(stage_agents) > 1 else "sequential"
            for a in stage_agents:
                node_idx += 1
                nid = f"node-{node_idx}"
                stage_node_ids.append(nid)
                deps = list(prev_stage_node_ids)
                kind = _node_kind_for(a.agent_type)
                nodes.append(
                    WorkflowNode(
                        id=nid,
                        name=a.name,
                        kind=kind,
                        agent_type=a.agent_type,
                        task=_build_node_task(a.agent_type, request, understanding),
                        status="planned",
                        depends_on=deps,
                        tools=a.tools,
                        model=a.model,
                        execution_mode=exec_mode,
                        stage=stage_num,
                    )
                )
                for d in deps:
                    edges.append({"from": d, "to": nid, "reason": f"stage {stage_num} input"})
            parallel_stages.append(stage_node_ids)
            prev_stage_node_ids = stage_node_ids

    return nodes, edges, parallel_stages


def _node_kind_for(agent_type: str) -> str:
    if agent_type in {"knowledge", "search"}:
        return "retrieval"
    if agent_type == "memory":
        return "memory"
    if agent_type in {"planner", "critic", "validator", "report"}:
        return agent_type
    return "agent"


# ── Real Agent Dispatcher ─────────────────────────────────────────────────────

def _dispatch_real_agent(
    agent_type: str,
    *,
    task: str,
    context: str,
    documents: list[str],
    data: dict[str, Any],
    model: str,
    timeout_s: float,
    max_retries: int,
    user_id: str | None,
    org_id: str | None,
) -> dict[str, Any]:
    """
    Execute a specialized agent either over HTTP to AI Service (when AWSE_USE_AI_SERVICE_HTTP=1)
    or directly through the canonical Agent Registry & unified provider gateway.
    """
    use_http = os.getenv("AWSE_USE_AI_SERVICE_HTTP", "").strip() == "1"
    ai_service_url = os.getenv("AI_SERVICE_URL", "").strip().rstrip("/")

    if use_http and ai_service_url:
        headers: dict[str, str] = {"Content-Type": "application/json"}
        if user_id:
            headers["x-user-id"] = user_id
        if org_id:
            headers["x-org-id"] = org_id
        resp = httpx.post(
            f"{ai_service_url}/api/v1/agents/run",
            json={
                "agent_type": agent_type,
                "task": task,
                "context": context,
                "documents": documents,
                "data": data,
                "model": model or "auto",
                "timeout_seconds": timeout_s,
                "max_retries": max_retries,
            },
            headers=headers,
            timeout=timeout_s + 5.0,
        )
        if resp.status_code >= 400:
            detail = resp.text[:300]
            try:
                detail = str(resp.json().get("detail") or detail)
            except Exception:
                pass
            return {
                "success": False,
                "status": "timeout" if resp.status_code == 504 else "failed",
                "answer": "",
                "error": detail,
                "model_used": model or "auto",
                "provider_used": "ai-service",
                "tokens_used": 0,
                "duration_ms": 0.0,
                "retries": 0,
            }
        return resp.json()

    agent_input = AgentInput(
        task=task,
        context=context,
        documents=documents,
        data=data,
        model=model or "auto",
        timeout_seconds=timeout_s,
        max_retries=max_retries,
        raise_on_error=False,
    )
    res = execute_registered_agent(
        agent_type,
        agent_input,
        user_id=user_id,
        org_id=org_id,
        persist=True,
    )
    return {
        "success": res.success,
        "status": res.status,
        "answer": res.answer,
        "data": res.data,
        "error": res.error,
        "model_used": res.model_used,
        "provider_used": res.provider_used,
        "tokens_used": res.tokens_used,
        "duration_ms": res.duration_ms,
        "retries": res.retries,
        "execution_id": res.execution_id,
    }


def _collect_rag_and_memory_context(
    request: OrchestrationRequest,
    rag_required: bool,
    memory_required: bool,
    external_search_required: bool = False,
    org_id: str = "default",
) -> tuple[list[str], list[EvidenceItem], str]:
    docs = [d for d in request.documents if d.strip()]
    evidence: list[EvidenceItem] = []
    mem_snippets: list[str] = []

    if docs:
        evidence.append(
            EvidenceItem(
                title="User-supplied documents",
                source="request.documents",
                relevance=f"{len(docs)} source document(s) supplied directly with task",
            )
        )

    if rag_required:
        try:
            hits = search_documents(
                request.problem,
                limit=5,
                organization_id=org_id or "default",
                mode="hybrid",
                min_score=0.14,
            )
            for hit in hits:
                docs.append(f"[{hit.source}] {hit.text}")
                evidence.append(
                    EvidenceItem(
                        title=f"Indexed chunk ({hit.chunk_id})",
                        source=hit.source,
                        relevance=f"Relevance score {hit.relevance:.2f}: {hit.text[:140]}",
                    )
                )
        except Exception as exc:
            logger.debug("RAG retrieval lookup skipped: %s", exc)

    if memory_required:
        try:
            from schemas.memory import MemorySearchRequest

            mem_hits = search_memories(
                MemorySearchRequest(
                    query=request.problem,
                    namespace=org_id or "local",
                    limit=4,
                )
            )
            for m in mem_hits:
                mem_snippets.append(f"[Memory:{m.scope}] {m.content}")
                evidence.append(
                    EvidenceItem(
                        title=f"Recalled workspace memory ({m.id})",
                        source=f"memory:{m.scope}",
                        relevance=m.content[:140],
                    )
                )
        except Exception as exc:
            logger.debug("Memory recall skipped: %s", exc)

    if external_search_required:
        try:
            from shared.search_engine import ExternalSearchRequest, execute_external_search

            ext_resp = execute_external_search(
                ExternalSearchRequest(query=request.problem[:300], top_k=5)
            )
            if ext_resp.results:
                for res in ext_resp.results:
                    pub = f", {res.published_at}" if res.published_at else ""
                    docs.append(f"[External:{res.citation_index}] {res.title} ({res.url}{pub}): {res.snippet}")
                    evidence.append(
                        EvidenceItem(
                            title=f"[{res.citation_index}] {res.title}",
                            source=res.url,
                            relevance=f"{res.domain}{pub} (score {res.relevance_score:.2f}): {res.snippet[:140]}",
                        )
                    )
        except Exception as exc:
            logger.debug("External search enrichment skipped: %s", exc)

    return docs, evidence, "\n".join(mem_snippets)


# ── Confidence & Report Synthesis ─────────────────────────────────────────────

def _compute_confidence(
    *,
    completed_count: int,
    total_count: int,
    validation_status: str,
    evidence_count: int,
    clarification_needed: bool,
    has_live_model: bool,
    qc_issue_count: int = 0,
) -> ConfidenceAssessment:
    score = 35
    basis: list[str] = []

    if total_count > 0:
        ratio = completed_count / total_count
        node_pts = round(ratio * 35)
        score += node_pts
        basis.append(f"{completed_count}/{total_count} workflow agents completed (+{node_pts} pts)")

    if validation_status == "passed":
        score += 18
        basis.append("Validator/Critic verification passed (+18 pts)")
    elif validation_status == "needs_revision":
        score += 9
        basis.append("Validator/Critic flagged revisions (+9 pts)")
    elif validation_status == "pending":
        basis.append("Execution not yet run (validation pending)")
    else:
        basis.append(f"Validation status: {validation_status} (+0 pts)")

    ev_pts = min(10, evidence_count * 3)
    if ev_pts > 0:
        score += ev_pts
        basis.append(f"{evidence_count} grounded evidence items attached (+{ev_pts} pts)")

    if has_live_model:
        score += 7
        basis.append("Verified LLM provider outputs recorded (+7 pts)")
    else:
        basis.append("No live LLM provider output recorded yet (+0 pts)")

    if clarification_needed:
        score -= 10
        basis.append("Clarification questions unanswered (-10 pts)")

    if qc_issue_count > 0:
        penalty = min(15, qc_issue_count * 3)
        score -= penalty
        basis.append(f"{qc_issue_count} unresolved quality-control warning(s) (-{penalty} pts)")

    bounded = max(10, min(98, score))
    level: Literal["low", "medium", "high"] = (
        "high" if bounded >= 78 else ("medium" if bounded >= 52 else "low")
    )
    return ConfidenceAssessment(score=bounded, level=level, basis=basis)


def _as_str_list(val: Any) -> list[str]:
    if not isinstance(val, list):
        return []
    return [str(x).strip() for x in val if str(x).strip()]


def _build_qc_report(
    node_payloads: dict[str, dict[str, Any]],
    final_nodes: list[WorkflowNode],
    *,
    revision_attempts: int = 0,
    max_revision_attempts: int = 1,
    revision_history: list[dict[str, Any]] | None = None,
    loop_prevented: bool = False,
) -> QualityControlReport:
    critic_node = next((n for n in final_nodes if n.agent_type == "critic"), None)
    validator_node = next((n for n in final_nodes if n.agent_type == "validator"), None)
    rec_node = next((n for n in final_nodes if n.agent_type == "recommendation"), None)

    critic_summary: CriticSummary | None = None
    if critic_node:
        if critic_node.status == "completed":
            cd = node_payloads.get(critic_node.id) or {}
            scores_raw = cd.get("scores") if isinstance(cd.get("scores"), dict) else {}
            scores = {str(k): int(v) for k, v in scores_raw.items() if isinstance(v, (int, float))}
            verdict = str(cd.get("verdict") or "approved")
            critic_summary = CriticSummary(
                verdict=verdict,
                overall_score=float(cd.get("overall_score") or 0.0),
                evaluation_method=str(cd.get("evaluation_method") or "structured_rubric"),
                scores=scores,
                unsupported_claims=_as_str_list(cd.get("unsupported_claims")),
                contradictions=_as_str_list(cd.get("contradictions")),
                missing_requirements=_as_str_list(cd.get("missing_requirements")),
                weak_evidence=_as_str_list(cd.get("weak_evidence")),
                flagged_assumptions=_as_str_list(cd.get("flagged_assumptions")),
                incomplete_outputs=_as_str_list(cd.get("incomplete_outputs")),
                suggestions=_as_str_list(cd.get("suggestions")),
                passed=bool(cd.get("passed", verdict == "approved")),
            )
        elif critic_node.status == "failed":
            critic_summary = CriticSummary(
                verdict="needs_revision",
                overall_score=0.0,
                evaluation_method="execution_failure_check",
                incomplete_outputs=[f"Critic execution failed: {critic_node.error or 'unknown error'}"],
                passed=False,
            )

    val_summary: ValidationSummary | None = None
    if validator_node:
        if validator_node.status == "completed":
            vd = node_payloads.get(validator_node.id) or {}
            valid_flag = bool(vd.get("valid", True))
            verdict = str(vd.get("verdict") or ("pass" if valid_flag else "fail"))
            val_summary = ValidationSummary(
                valid=valid_flag,
                verdict=verdict,
                score=int(vd.get("score") or (100 if valid_flag else 0)),
                passed=bool(vd.get("passed", verdict == "pass" and valid_flag)),
                evaluation_method=str(vd.get("evaluation_method") or "deterministic_rules+llm_audit"),
                checks=[c for c in (vd.get("checks") or []) if isinstance(c, dict)],
                issues=[i for i in (vd.get("issues") or []) if isinstance(i, dict)],
                schema_errors=_as_str_list(vd.get("schema_errors")),
                missing_sections=_as_str_list(vd.get("missing_sections")),
                citation_issues=_as_str_list(vd.get("citation_issues")),
                numerical_issues=_as_str_list(vd.get("numerical_issues")),
                missing_or_failed_agents=_as_str_list(vd.get("missing_or_failed_agents")),
                feedback=str(vd.get("feedback") or ""),
            )
        elif validator_node.status == "failed":
            val_summary = ValidationSummary(
                valid=False,
                verdict="fail",
                score=0,
                passed=False,
                evaluation_method="execution_failure_check",
                missing_or_failed_agents=[f"{validator_node.name}: {validator_node.error or 'failed'}"],
                feedback=validator_node.error or "Validator agent failed to execute.",
            )

    rec_summary: RecommendationSummary | None = None
    if rec_node and rec_node.status == "completed":
        rd = node_payloads.get(rec_node.id) or {}
        rec_summary = RecommendationSummary(
            recommended_option=str(rd.get("recommended_option") or ""),
            rationale=str(rd.get("rationale") or rec_node.output[:400]),
            evaluation_method=str(rd.get("evaluation_method") or "multi_criteria_matrix"),
            evaluation_criteria=[c for c in (rd.get("evaluation_criteria") or []) if isinstance(c, dict)],
            alternatives=[a for a in (rd.get("alternatives") or []) if isinstance(a, dict)],
            trade_offs=_as_str_list(rd.get("trade_offs")),
            uncertainty=dict(rd.get("uncertainty")) if isinstance(rd.get("uncertainty"), dict) else {},
        )

    warnings: list[str] = []
    seen_w: set[str] = set()
    for items in (
        critic_summary.contradictions if critic_summary else [],
        critic_summary.unsupported_claims if critic_summary else [],
        critic_summary.missing_requirements if critic_summary else [],
        critic_summary.weak_evidence if critic_summary else [],
        critic_summary.incomplete_outputs if critic_summary else [],
        val_summary.schema_errors if val_summary else [],
        val_summary.missing_sections if val_summary else [],
        val_summary.citation_issues if val_summary else [],
        val_summary.numerical_issues if val_summary else [],
        val_summary.missing_or_failed_agents if val_summary else [],
    ):
        for w in items:
            if w and w not in seen_w:
                seen_w.add(w)
                warnings.append(w)

    return QualityControlReport(
        critic=critic_summary,
        validation=val_summary,
        recommendation=rec_summary,
        warnings=warnings[:20],
        revision_attempts=revision_attempts,
        max_revision_attempts=max_revision_attempts,
        revision_history=list(revision_history or []),
        loop_prevented=loop_prevented,
    )


def _qc_needs_revision(qc: QualityControlReport) -> tuple[bool, list[str]]:
    reasons: list[str] = []
    if qc.critic and (
        qc.critic.verdict in {"needs_revision", "rejected"}
        or qc.critic.contradictions
        or qc.critic.unsupported_claims
        or qc.critic.missing_requirements
    ):
        reasons.append(f"critic:{qc.critic.verdict}")
    if qc.validation and (
        not qc.validation.valid
        or not qc.validation.passed
        or qc.validation.verdict in {"fail", "warn"}
    ):
        reasons.append(f"validator:{qc.validation.verdict}")
    return bool(reasons), reasons


def _execute_single_node(
    node: WorkflowNode,
    *,
    execution_id: str,
    plan: OrchestrationResponse,
    understanding: ProblemUnderstanding,
    request: OrchestrationRequest,
    shared_ctx: str,
    docs: list[str],
    evidence: list[EvidenceItem],
    prior_blocks: list[str],
    nodes_by_id: dict[str, WorkflowNode],
    node_order: list[str],
    numeric_series: list[float],
) -> tuple[WorkflowNode, dict[str, Any]]:
    if is_execution_cancelled(execution_id):
        return node.model_copy(update={"status": "cancelled"}), {}

    node_data: dict[str, Any] = {"domain": plan.domain}
    if node.agent_type == "analytics" and numeric_series:
        node_data["series"] = numeric_series
    if node.agent_type == "recommendation":
        node_data["mode"] = "compare"
        node_data["criteria"] = list(plan.decision_factors)
        node_data["requirements"] = list(understanding.constraints) + list(understanding.expected_outcomes)
        node_data["context"] = shared_ctx[:4000]
    if node.agent_type == "critic":
        node_data["requirements"] = list(understanding.constraints) + list(understanding.expected_outcomes)
        node_data["assumptions"] = list(plan.assumptions)
        if docs:
            node_data["documents"] = docs[:10]
    if node.agent_type == "validator":
        if docs:
            node_data["documents"] = docs[:10]
        if evidence:
            node_data["sources_metadata"] = [{"title": e.title, "source": e.source} for e in evidence]
        expected_upstream_ids = [
            nid
            for nid in node_order
            if nid != node.id
            and nodes_by_id[nid].agent_type not in {"critic", "validator"}
            and nodes_by_id[nid].stage <= node.stage
        ]
        node_data["workflow_state"] = {
            "total_nodes": len(expected_upstream_ids),
            "completed_nodes": [
                nid for nid in expected_upstream_ids if nodes_by_id[nid].status == "completed"
            ],
            "failed_nodes": [
                nid
                for nid in expected_upstream_ids
                if nodes_by_id[nid].status in {"failed", "skipped"}
            ],
            "agent_outputs": {
                nodes_by_id[nid].name: nodes_by_id[nid].output
                for nid in expected_upstream_ids
                if nodes_by_id[nid].status == "completed" and nodes_by_id[nid].output
            },
        }
    if node.agent_type == "report":
        node_data["agent_findings"] = {
            nodes_by_id[k].name: nodes_by_id[k].output[:700]
            for k in node_order
            if nodes_by_id[k].status == "completed"
        }

    node_task = node.task
    candidate_blocks = [
        f"[{nodes_by_id[nid].name}]: {nodes_by_id[nid].output[:900]}"
        for nid in node_order
        if nodes_by_id[nid].status == "completed"
        and nodes_by_id[nid].output
        and nodes_by_id[nid].agent_type not in {"critic", "validator"}
    ]
    if node.agent_type in {"critic", "validator"} and candidate_blocks:
        node_task = f"{node.task}\n\nCandidate Solution Outputs:\n" + "\n".join(candidate_blocks[-4:])

    attempts_made = 0
    last_res: dict[str, Any] = {}
    max_attempts = max(1, request.max_retries + 1)

    for attempt in range(1, max_attempts + 1):
        if is_execution_cancelled(execution_id):
            return node.model_copy(update={"status": "cancelled", "attempts": attempts_made}), {}
        attempts_made = attempt
        try:
            last_res = _dispatch_real_agent(
                node.agent_type,
                task=node_task,
                context=shared_ctx[:12000],
                documents=docs[:8],
                data=node_data,
                model=request.model or node.model or "auto",
                timeout_s=request.node_timeout_seconds,
                max_retries=0,  # AWSE manages node-level retries & logging explicitly
                user_id=plan.user_id,
                org_id=plan.org_id,
            )
            if last_res.get("success"):
                payload = last_res.get("data")
                return (
                    node.model_copy(
                        update={
                            "status": "completed",
                            "attempts": attempts_made,
                            "duration_ms": float(last_res.get("duration_ms") or 0.0),
                            "tokens_used": int(last_res.get("tokens_used") or 0),
                            "model": str(last_res.get("model_used") or node.model),
                            "output": str(last_res.get("answer") or ""),
                            "error": None,
                        }
                    ),
                    dict(payload) if isinstance(payload, dict) else {},
                )
            err_text = str(last_res.get("error") or "Agent returned unsuccessful result")
            # Non-retryable permission / disabled / credential failures exit immediately
            if last_res.get("status") in {"forbidden", "disabled"} or "missing_credentials" in err_text.lower() or "no ai provider" in err_text.lower():
                break
            if attempt < max_attempts:
                time.sleep(0.15 * attempt)
        except Exception as exc:
            last_res = {"error": str(exc), "status": "failed"}
            if attempt < max_attempts:
                time.sleep(0.15 * attempt)

    return (
        node.model_copy(
            update={
                "status": "failed" if last_res.get("status") != "cancelled" else "cancelled",
                "attempts": attempts_made,
                "duration_ms": float(last_res.get("duration_ms") or 0.0),
                "tokens_used": int(last_res.get("tokens_used") or 0),
                "output": "",
                "error": str(last_res.get("error") or "Agent node execution failed"),
            }
        ),
        {},
    )


def _extract_numeric_series(problem: str, context: str | None) -> list[float] | None:
    text = f"{problem} {context or ''}"
    match = re.search(r"\[\s*(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?){2,})\s*\]", text)
    if not match:
        return None
    try:
        return [float(x.strip()) for x in match.group(1).split(",")]
    except ValueError:
        return None


def _build_solution_report(plan: OrchestrationResponse) -> SolutionReport:
    """Step 18: Build real report strictly from agent outputs. ZERO hardcoded agriculture pricing."""
    now_iso = datetime.now(UTC).isoformat()
    report_node = next((n for n in plan.workflow if n.agent_type == "report" and n.status == "completed"), None)
    rec_node = next((n for n in plan.workflow if n.agent_type == "recommendation" and n.status == "completed"), None)
    planner_node = next((n for n in plan.workflow if n.agent_type == "planner" and n.status == "completed"), None)
    critic_node = next((n for n in plan.workflow if n.agent_type == "critic" and n.status == "completed"), None)
    validator_node = next((n for n in plan.workflow if n.agent_type == "validator" and n.status == "completed"), None)

    completed_outputs = {n.name: n.output for n in plan.workflow if n.status == "completed" and n.output}
    basis = plan.explainability.confidence_basis.basis if plan.explainability else []

    # Synthesize structured report via unified gateway ONLY if agents produced outputs
    agent_summary = "\n".join(f"- {name}: {out[:700]}" for name, out in completed_outputs.items())
    if completed_outputs:
        sys_prompt = (
            "You are the NEXUS AWSE Solution Report Synthesizer. "
            "Do NOT expose chain-of-thought. NEVER invent fabricated pricing numbers. "
            "If exact pricing data is absent from agent findings, explicitly state that local vendor quotes/BOM inputs are required and explain uncertainty.\n"
            "Return ONLY valid JSON:\n"
            '{"title": str, "summary": str, "recommendation": str, "implementation_steps": [str], '
            '"cost_assessment": {"estimate": str, "data_source": str, "assumptions": [str], "uncertainty": str}, '
            '"risks": [str]}'
        )
        user_msg = (
            f"Objective: {plan.understanding.objective if plan.understanding else plan.problem}\n"
            f"Domain: {plan.domain}\n"
            f"Constraints: {', '.join(plan.understanding.constraints if plan.understanding else [])}\n"
            f"Completed Agent Findings:\n{agent_summary}"
        )
        try:
            parsed, _resp = complete_json(
                [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_msg}],
                temperature=0.2,
                max_tokens=1100,
                task_type="creative",
                timeout_s=25.0,
            )
            if isinstance(parsed, dict) and parsed.get("recommendation"):
                raw_cost = parsed.get("cost_assessment") if isinstance(parsed.get("cost_assessment"), dict) else {}
                cost_obj = CostAssessment(
                    estimate=str(raw_cost.get("estimate") or "Not quantified — requires verified BOM/vendor quotes for the target scope."),
                    data_source=str(raw_cost.get("data_source") or "Synthesized strictly from completed AWSE agent outputs and user constraints"),
                    assumptions=[str(a) for a in raw_cost.get("assumptions", plan.assumptions) if str(a).strip()],
                    uncertainty=str(raw_cost.get("uncertainty") or "High variance until local labor, supplier pricing, and scale are confirmed."),
                )
                steps = [str(s) for s in parsed.get("implementation_steps", []) if str(s).strip()] or plan.plan
                risks = [str(r) for r in parsed.get("risks", []) if str(r).strip()]
                return SolutionReport(
                    request_id=plan.request_id,
                    execution_id=plan.execution.execution_id,
                    title=str(parsed.get("title") or f"AWSE Solution Report — {plan.domain.replace('_', ' ').title()}"),
                    summary=str(parsed.get("summary") or f"Synthesized multi-agent outcome for: {plan.problem}"),
                    recommendation=str(parsed["recommendation"]),
                    implementation_steps=steps,
                    cost_estimate=cost_obj.estimate,
                    cost_assessment=cost_obj,
                    risks=risks or ["Validate key assumptions during small-scale pilot before full rollout."],
                    confidence_score=plan.confidence,
                    confidence_basis=basis,
                    validation_status=plan.validation_status,
                    evidence=plan.evidence,
                    generated_at=now_iso,
                )
        except Exception as exc:
            logger.debug("Live JSON report synthesis fell back to agent-derived assembly (%s)", exc)

    # Assemble directly from completed agent outputs (no hardcoded agriculture/domain templates!)
    recommendation_text = (
        (rec_node.output if rec_node else "")
        or (report_node.output[:900] if report_node else "")
        or next(iter(completed_outputs.values()), "")
        or "Execution did not produce usable agent outputs; check provider credentials or retry failed nodes."
    )
    impl_steps = list(plan.plan)
    if planner_node and planner_node.output:
        parsed_steps = [line.strip() for line in planner_node.output.splitlines() if line.strip() and not line.lower().startswith("execution plan")]
        if parsed_steps:
            impl_steps = parsed_steps[:8]

    risks_list: list[str] = []
    if plan.quality_control:
        for w in plan.quality_control.warnings[:3]:
            if w and w not in risks_list:
                risks_list.append(w)
    if critic_node and critic_node.output and not (plan.quality_control and plan.quality_control.warnings):
        risks_list.append(f"Critic review: {critic_node.output[:260]}")
    if validator_node and validator_node.output and not (plan.quality_control and plan.quality_control.validation):
        risks_list.append(f"Validation check: {validator_node.output[:260]}")
    if plan.execution.errors:
        risks_list.append(f"Incomplete workflow steps: {'; '.join(plan.execution.errors[:2])}")
    if not risks_list:
        risks_list.append("Verify operational assumptions, scale parameters, and local cost drivers before production rollout.")

    rec_qc = plan.quality_control.recommendation if plan.quality_control else None
    has_completed = bool(completed_outputs)
    cost_assessment = CostAssessment(
        estimate=(
            "Quantitative budget estimate unavailable — no verified vendor quotes or BOM unit prices were provided in inputs."
            if has_completed
            else "Unavailable — workflow failed before gathering cost inputs."
        ),
        data_source="User input inspection + executed AWSE agent outputs (zero hardcoded pricing used)",
        assumptions=plan.assumptions[:4] or ["Target quantities, local unit rates, and deployment scale remain unconfirmed"],
        uncertainty="±40% or greater until unit pricing, infrastructure sizing, and local vendor quotes are supplied.",
    )

    return SolutionReport(
        request_id=plan.request_id,
        execution_id=plan.execution.execution_id,
        title=f"AWSE Report: {plan.understanding.objective[:90] if plan.understanding else plan.domain}",
        summary=report_node.output[:400] if report_node else f"Compiled across {len(completed_outputs)} completed specialized agent outputs.",
        recommendation=recommendation_text,
        implementation_steps=impl_steps,
        cost_estimate=cost_assessment.estimate,
        cost_assessment=cost_assessment,
        risks=risks_list,
        alternatives=list(rec_qc.alternatives) if rec_qc else [],
        trade_offs=list(rec_qc.trade_offs) if rec_qc else [],
        uncertainty=dict(rec_qc.uncertainty) if rec_qc else {},
        confidence_score=plan.confidence,
        confidence_basis=basis,
        validation_status=plan.validation_status,
        evidence=plan.evidence,
        generated_at=now_iso,
    )


# ── Public Orchestration API ──────────────────────────────────────────────────

def build_orchestration(
    request: OrchestrationRequest,
    *,
    user_id: str | None = None,
    org_id: str | None = None,
) -> OrchestrationResponse:
    registry = _registry_map()
    understanding = _understand_problem(request)
    selected_agents, retrieval_flags, selected_tools = _select_agents_and_capabilities(
        request, understanding, registry
    )
    workflow, edges, parallel_stages = _synthesize_dag(request, understanding, selected_agents)

    workflow_id = f"wf_{uuid4().hex[:10]}"
    execution_id = f"exec_{uuid4().hex[:10]}"
    req_id = request.request_id or f"orch_{uuid4().hex[:12]}"
    started = datetime.now(UTC).isoformat()

    agent_steps = [
        AgentStep(
            name=a.name,
            agent_type=a.agent_type,
            role=str(registry.get(a.agent_type, {}).get("responsibility", a.reason)),
            reason=a.reason,
            status="planned",
            output=f"Scheduled in group {a.parallel_group} ({'parallel' if any(len(s) > 1 for s in parallel_stages) else 'sequential'}).",
            tools=a.tools,
            model_used=a.model,
        )
        for a in selected_agents
    ]

    plan_steps = [
        f"[{n.agent_type.upper()}] {n.task}" for n in workflow
    ]

    assumptions = [
        *understanding.missing_information,
        "Agent outputs are validated prior to final recommendation synthesis.",
    ]
    if not understanding.missing_information:
        assumptions.append("Provided problem constraints reflect current pilot scope.")

    confidence = _compute_confidence(
        completed_count=0,
        total_count=len(workflow),
        validation_status="pending",
        evidence_count=1 + len(request.documents),
        clarification_needed=understanding.clarification_needed,
        has_live_model=False,
    )

    evidence = [
        EvidenceItem(
            title="AWSE Problem Interpretation",
            source=f"domain:{understanding.domain}",
            relevance=f"Objective: {understanding.objective}; Complexity: {understanding.complexity}",
        )
    ]

    explainability = ExplainabilityMetadata(
        workflow_summary=(
            f"Synthesized {len(workflow)}-node DAG across {len(parallel_stages)} stage(s) "
            f"selecting {len(selected_agents)} specialized agent(s) for domain '{understanding.domain}'."
        ),
        agent_selection_reasons={a.agent_type: a.reason for a in selected_agents},
        dag_edges=edges,
        parallel_stages=parallel_stages,
        retrieval_decisions=retrieval_flags,
        decision_factors=understanding.constraints,
        validation_summary="Pending DAG execution",
        confidence_basis=confidence,
    )

    response = OrchestrationResponse(
        request_id=req_id,
        problem=request.problem.strip(),
        intent=understanding.objective,
        domain=understanding.domain,
        plan=plan_steps,
        agents=agent_steps,
        next_actions=(
            understanding.clarification_questions
            if understanding.clarification_needed
            else ["Execute synthesized workflow DAG", "Review agent evidence and validation verdict", "Export solution report"]
        ),
        complexity=understanding.complexity,
        selected_tools=selected_tools,
        rag_required=retrieval_flags["rag_required"],
        memory_required=retrieval_flags["memory_required"],
        external_search_required=retrieval_flags["external_search_required"],
        validation_required=any(a.agent_type in {"critic", "validator"} for a in selected_agents),
        workflow=workflow,
        evidence=evidence,
        decision_factors=understanding.constraints,
        assumptions=assumptions,
        confidence=confidence.score,
        validation_status="pending",
        execution=WorkflowExecutionState(
            workflow_id=workflow_id,
            execution_id=execution_id,
            status="planned",
            current_node=workflow[0].id if workflow else None,
            start_time=started,
            metrics={"planned_nodes": float(len(workflow)), "stages": float(len(parallel_stages))},
        ),
        understanding=understanding,
        selected_agents=selected_agents,
        explainability=explainability,
        user_id=user_id,
        org_id=org_id,
    )

    save_awse_execution(response, request_payload=request.model_dump())
    return response


def _run_dag_nodes(
    plan: OrchestrationResponse,
    request: OrchestrationRequest,
    *,
    retry_only_incomplete: bool = False,
) -> OrchestrationResponse:
    """Steps 14-20: Execute planned DAG stages (sequentially across stages, parallel inside multi-node stages)."""
    execution_id = plan.execution.execution_id
    understanding = plan.understanding or ProblemUnderstanding(
        objective=plan.intent,
        constraints=plan.decision_factors,
        expected_outcomes=[],
        domain=plan.domain,
        complexity=plan.complexity if plan.complexity in {"low", "medium", "high"} else "medium",  # type: ignore[arg-type]
    )

    docs, collected_evidence, mem_context = _collect_rag_and_memory_context(
        request,
        plan.rag_required,
        plan.memory_required,
        external_search_required=plan.external_search_required,
        org_id=plan.org_id or "default",
    )
    evidence: list[EvidenceItem] = [*plan.evidence]
    for ev in collected_evidence:
        if ev.title not in {e.title for e in evidence}:
            evidence.append(ev)

    nodes_by_id = {n.id: n for n in plan.workflow}
    node_order = [n.id for n in plan.workflow]
    stages = plan.explainability.parallel_stages if plan.explainability and plan.explainability.parallel_stages else [[nid] for nid in node_order]

    numeric_series = _extract_numeric_series(request.problem, request.context)
    running_outputs: dict[str, str] = dict(plan.execution.agent_outputs)
    node_payloads: dict[str, dict[str, Any]] = {}
    errors: list[str] = [] if retry_only_incomplete else list(plan.execution.errors)

    # Mark execution running
    running_state = plan.execution.model_copy(
        update={
            "status": "running",
            "cancelled": False,
            "cancelled_nodes": [],
            "end_time": None,
        }
    )
    save_awse_execution(plan.model_copy(update={"execution": running_state}), request_payload=request.model_dump())

    for stage_ids in stages:
        if is_execution_cancelled(execution_id):
            break

        stage_nodes = [nodes_by_id[nid] for nid in stage_ids if nid in nodes_by_id]
        to_run: list[WorkflowNode] = []
        for n in stage_nodes:
            if retry_only_incomplete and n.status == "completed":
                continue
            deps_ok = all(
                nodes_by_id[d].status == "completed"
                for d in n.depends_on
                if d in nodes_by_id
            )
            # Failure recovery: critic/validator/report/recommendation still run with partial upstream context!
            allow_partial_downstream = n.agent_type in {"critic", "validator", "report", "recommendation"} and any(
                nodes_by_id[d].status == "completed" for d in n.depends_on if d in nodes_by_id
            )
            if deps_ok or allow_partial_downstream:
                to_run.append(n)
            else:
                nodes_by_id[n.id] = n.model_copy(
                    update={"status": "skipped", "error": "Skipped because upstream dependency failed."}
                )

        if not to_run:
            continue

        # Compose accumulated context from prior completed nodes
        prior_blocks = [
            f"[{nodes_by_id[nid].name}]: {nodes_by_id[nid].output[:900]}"
            for nid in node_order
            if nodes_by_id[nid].status == "completed" and nodes_by_id[nid].output
        ]
        shared_ctx_parts = [request.context or "", mem_context, "\n".join(prior_blocks)]
        shared_ctx = "\n\n".join(p.strip() for p in shared_ctx_parts if p and p.strip())

        def run_node(node: WorkflowNode) -> tuple[WorkflowNode, dict[str, Any]]:
            return _execute_single_node(
                node,
                execution_id=execution_id,
                plan=plan,
                understanding=understanding,
                request=request,
                shared_ctx=shared_ctx,
                docs=docs,
                evidence=evidence,
                prior_blocks=prior_blocks,
                nodes_by_id=nodes_by_id,
                node_order=node_order,
                numeric_series=numeric_series,
            )

        if len(to_run) > 1 and request.execution_mode != "sequential":
            with ThreadPoolExecutor(max_workers=min(4, len(to_run))) as pool:
                futures = {pool.submit(run_node, n): n.id for n in to_run}
                for fut in as_completed(futures):
                    finished, payload = fut.result()
                    nodes_by_id[finished.id] = finished
                    if payload:
                        node_payloads[finished.id] = payload
        else:
            for n in to_run:
                finished, payload = run_node(n)
                nodes_by_id[finished.id] = finished
                if payload:
                    node_payloads[finished.id] = payload

        # Record stage outputs & persist incremental state
        for nid in stage_ids:
            n = nodes_by_id.get(nid)
            if not n:
                continue
            if n.status == "completed":
                running_outputs[n.name] = n.output
                evidence.append(
                    EvidenceItem(
                        title=f"{n.name} output",
                        source=f"agent:{n.agent_type} ({n.model})",
                        relevance=n.output[:180],
                    )
                )
            elif n.status == "failed" and n.error:
                errors.append(f"{n.name}: {n.error}")

    # Handle cancellation cleanly
    was_cancelled = is_execution_cancelled(execution_id)
    if was_cancelled:
        for nid in node_order:
            if nodes_by_id[nid].status in {"planned", "running", "retrying"}:
                nodes_by_id[nid] = nodes_by_id[nid].model_copy(update={"status": "cancelled"})

    # Bounded Quality-Control Revision Loop (never infinite: capped at max_qc_revisions <= 2)
    max_qc_revisions = max(0, min(2, int(getattr(request, "max_qc_revisions", 1))))
    revision_attempts = 0
    revision_history: list[dict[str, Any]] = []
    initial_nodes = [nodes_by_id[nid] for nid in node_order]
    qc_report = _build_qc_report(
        node_payloads,
        initial_nodes,
        revision_attempts=0,
        max_revision_attempts=max_qc_revisions,
        revision_history=revision_history,
        loop_prevented=False,
    )
    needs_rev, rev_reasons = _qc_needs_revision(qc_report)

    while not was_cancelled and needs_rev and revision_attempts < max_qc_revisions:
        revision_attempts += 1
        before_critic = qc_report.critic.verdict if qc_report.critic else "none"
        before_val = qc_report.validation.verdict if qc_report.validation else "none"

        feedback_lines = list(qc_report.warnings[:6])
        if qc_report.critic and qc_report.critic.suggestions:
            feedback_lines.extend(qc_report.critic.suggestions[:4])
        if qc_report.validation and qc_report.validation.feedback:
            feedback_lines.append(qc_report.validation.feedback)
        revision_banner = (
            f"QUALITY CONTROL REVISION ATTEMPT {revision_attempts}/{max_qc_revisions}:\n"
            + "\n".join(f"- {line}" for line in feedback_lines[:10])
            + "\nAddress every flagged issue using grounded evidence; explicitly mark unconfirmed facts as uncertain."
        )

        # Re-run core synthesis nodes first, then report, then critic & validator
        synth_nodes = [
            nodes_by_id[nid]
            for nid in node_order
            if nodes_by_id[nid].agent_type in {"reasoning", "recommendation", "code", "summarizer"}
        ]
        report_nodes = [nodes_by_id[nid] for nid in node_order if nodes_by_id[nid].agent_type == "report"]
        qc_nodes = [nodes_by_id[nid] for nid in node_order if nodes_by_id[nid].agent_type in {"critic", "validator"}]

        for phase_group in (synth_nodes, report_nodes, qc_nodes):
            if not phase_group or is_execution_cancelled(execution_id):
                continue
            prior_blocks = [
                f"[{nodes_by_id[nid].name}]: {nodes_by_id[nid].output[:900]}"
                for nid in node_order
                if nodes_by_id[nid].status == "completed" and nodes_by_id[nid].output
            ]
            rev_ctx = "\n\n".join(p for p in (revision_banner, request.context or "", mem_context, "\n".join(prior_blocks)) if p and p.strip())
            for rev_node in phase_group:
                updated_node, payload = _execute_single_node(
                    rev_node,
                    execution_id=execution_id,
                    plan=plan,
                    understanding=understanding,
                    request=request,
                    shared_ctx=rev_ctx,
                    docs=docs,
                    evidence=evidence,
                    prior_blocks=prior_blocks,
                    nodes_by_id=nodes_by_id,
                    node_order=node_order,
                    numeric_series=numeric_series,
                )
                nodes_by_id[rev_node.id] = updated_node
                if updated_node.status == "completed":
                    running_outputs[updated_node.name] = updated_node.output
                if payload:
                    node_payloads[rev_node.id] = payload

        if is_execution_cancelled(execution_id):
            was_cancelled = True
            break

        current_nodes = [nodes_by_id[nid] for nid in node_order]
        qc_report = _build_qc_report(
            node_payloads,
            current_nodes,
            revision_attempts=revision_attempts,
            max_revision_attempts=max_qc_revisions,
            revision_history=revision_history,
            loop_prevented=False,
        )
        needs_rev, next_reasons = _qc_needs_revision(qc_report)
        revision_history.append(
            {
                "attempt": revision_attempts,
                "reasons": rev_reasons[:5],
                "before_critic_verdict": before_critic,
                "before_validation_verdict": before_val,
                "after_critic_verdict": qc_report.critic.verdict if qc_report.critic else "none",
                "after_validation_verdict": qc_report.validation.verdict if qc_report.validation else "none",
            }
        )
        rev_reasons = next_reasons

    final_nodes = [nodes_by_id[nid] for nid in node_order]
    loop_prevented = bool(not was_cancelled and needs_rev and max_qc_revisions > 0 and revision_attempts >= max_qc_revisions)
    qc_report = _build_qc_report(
        node_payloads,
        final_nodes,
        revision_attempts=revision_attempts,
        max_revision_attempts=max_qc_revisions,
        revision_history=revision_history,
        loop_prevented=loop_prevented,
    )

    completed_ids = [n.id for n in final_nodes if n.status == "completed"]
    failed_ids = [n.id for n in final_nodes if n.status in {"failed", "skipped"}]
    cancelled_ids = [n.id for n in final_nodes if n.status == "cancelled"]

    # Determine validation verdict honestly from real Validator & Critic structured outputs
    if was_cancelled:
        validation_status = "cancelled"
    elif qc_report.validation is not None:
        if not qc_report.validation.valid or qc_report.validation.verdict == "fail":
            validation_status = "failed"
        elif not qc_report.validation.passed or qc_report.validation.verdict == "warn":
            validation_status = "needs_revision"
        elif qc_report.critic and qc_report.critic.verdict in {"needs_revision", "rejected"}:
            validation_status = "needs_revision"
        else:
            validation_status = "passed"
    elif qc_report.critic is not None:
        if qc_report.critic.verdict == "rejected":
            validation_status = "failed"
        elif qc_report.critic.verdict == "needs_revision":
            validation_status = "needs_revision"
        else:
            validation_status = "passed"
    elif completed_ids:
        validation_status = "partial"
    else:
        validation_status = "failed"

    overall_status = (
        "cancelled"
        if was_cancelled
        else (
            "failed"
            if len(completed_ids) == 0
            else ("completed" if len(failed_ids) == 0 else "completed_with_warnings")
        )
    )

    has_live_llm = any(
        n.status == "completed" and n.tokens_used > 0 for n in final_nodes
    )
    confidence = _compute_confidence(
        completed_count=len(completed_ids),
        total_count=len(final_nodes),
        validation_status=validation_status,
        evidence_count=len(evidence),
        clarification_needed=understanding.clarification_needed,
        has_live_model=has_live_llm,
        qc_issue_count=len(qc_report.warnings),
    )

    updated_agents = [
        AgentStep(
            name=n.name,
            agent_type=n.agent_type,
            role=next((a.role for a in plan.agents if a.name == n.name), n.task),
            reason=next((a.reason for a in plan.agents if a.name == n.name), ""),
            status=n.status,
            output=n.output or (f"Failed: {n.error}" if n.error else f"Status: {n.status}"),
            tools=n.tools,
            model_used=n.model,
            duration_ms=n.duration_ms,
            tokens_used=n.tokens_used,
            attempts=n.attempts,
            error=n.error,
        )
        for n in final_nodes
    ]

    final_output = (
        running_outputs.get("Report Generator Agent")
        or running_outputs.get("Recommendation Agent")
        or running_outputs.get("Reasoning Agent")
        or next(reversed(list(running_outputs.values())), "")
        or (f"Execution {overall_status}: {'; '.join(errors[:2])}" if errors else f"Execution {overall_status}.")
    )

    total_duration_ms = round(sum(n.duration_ms for n in final_nodes), 2)
    total_tokens = sum(n.tokens_used for n in final_nodes)
    completed_at = datetime.now(UTC).isoformat()

    updated_explain = (
        plan.explainability.model_copy(
            update={
                "validation_summary": f"Status={validation_status}; {len(completed_ids)}/{len(final_nodes)} nodes succeeded.",
                "confidence_basis": confidence,
            }
        )
        if plan.explainability
        else None
    )

    updated_resp = plan.model_copy(
        update={
            "agents": updated_agents,
            "workflow": final_nodes,
            "evidence": evidence,
            "validation_status": validation_status,
            "confidence": confidence.score,
            "explainability": updated_explain,
            "quality_control": qc_report,
            "execution": plan.execution.model_copy(
                update={
                    "status": overall_status,
                    "current_node": None,
                    "completed_nodes": completed_ids,
                    "failed_nodes": failed_ids,
                    "cancelled_nodes": cancelled_ids,
                    "end_time": completed_at,
                    "agent_outputs": running_outputs,
                    "errors": errors,
                    "metrics": {
                        "total_nodes": float(len(final_nodes)),
                        "completed_nodes": float(len(completed_ids)),
                        "failed_nodes": float(len(failed_ids)),
                        "total_duration_ms": float(total_duration_ms),
                        "total_tokens": float(total_tokens),
                        "confidence": float(confidence.score),
                    },
                    "final_output": final_output,
                    "cancelled": was_cancelled,
                }
            ),
        }
    )

    # Persist summary memory automatically when memory_required and execution produced output
    if plan.memory_required and completed_ids and final_output:
        try:
            from schemas.memory import MemoryCreateRequest

            store_memory(
                MemoryCreateRequest(
                    content=f"AWSE [{plan.domain}] {understanding.objective}: {final_output[:300]}",
                    scope="agent",
                    namespace=plan.org_id or "local",
                    importance=65,
                    metadata={
                        "domain": plan.domain,
                        "execution_id": plan.execution.execution_id,
                    },
                )
            )
        except Exception:
            pass

    generated_report = _build_solution_report(updated_resp)
    final_resp = updated_resp.model_copy(update={"report": generated_report})
    save_awse_execution(final_resp, request_payload=request.model_dump(), report=generated_report)
    return final_resp


def execute_orchestration(
    request: OrchestrationRequest,
    *,
    user_id: str | None = None,
    org_id: str | None = None,
) -> OrchestrationResponse:
    plan = build_orchestration(request, user_id=user_id, org_id=org_id)
    return _run_dag_nodes(plan, request, retry_only_incomplete=False)


def generate_solution_report(
    request: OrchestrationRequest,
    *,
    user_id: str | None = None,
    org_id: str | None = None,
) -> SolutionReport:
    if request.request_id:
        existing = get_awse_execution(request.request_id)
        if existing:
            resp, _req_data = existing
            if resp.report is not None and resp.execution.status in {"completed", "completed_with_warnings"}:
                return resp.report
    executed = execute_orchestration(request, user_id=user_id, org_id=org_id)
    return executed.report or _build_solution_report(executed)


def list_executions_history(
    *,
    limit: int = 30,
    domain: str | None = None,
    status: str | None = None,
    org_id: str | None = None,
) -> list[AwseExecutionSummary]:
    return list_awse_executions(limit=limit, domain=domain, status=status, org_id=org_id)


def get_execution_detail(execution_id: str) -> OrchestrationResponse | None:
    found = get_awse_execution(execution_id)
    return found[0] if found else None


def cancel_execution(execution_id: str) -> OrchestrationResponse | None:
    return mark_cancelled(execution_id)


def retry_execution(execution_id: str) -> OrchestrationResponse | None:
    found = get_awse_execution(execution_id)
    if not found:
        return None
    prior_resp, req_dict = found
    req = OrchestrationRequest.model_validate(req_dict or {"problem": prior_resp.problem})
    return _run_dag_nodes(prior_resp, req, retry_only_incomplete=True)
