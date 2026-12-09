"""NEXUS AI — Canonical Registry for all 13 Specialized Agents."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

from shared.contracts import (
    AgentConfigPatch,
    AgentExecutionResult,
    AgentInput,
    AgentModelRequirements,
    AgentPolicy,
    AgentSpec,
    AgentToolSpec,
)
from shared.store import (
    get_agent_metrics,
    get_config_override,
    list_executions,
    upsert_config_override,
)

_AGENTS_DIR = Path(__file__).resolve().parents[1]

_BASE_SPECS: dict[str, AgentSpec] = {
    "analytics": AgentSpec(
        type="analytics",
        folder="analytics-agent",
        name="Data Analyst Agent",
        version="2.0.0",
        category="Data",
        responsibility="Perform statistical KPI analysis, detect numeric anomalies, generate optimized SQL, and produce prioritized business recommendations.",
        description="Analyses structured metrics, computes anomalies via Z-score statistics, writes optimized SQL, and synthesizes actionable insights.",
        icon="📊",
        temperature=0.2,
        permissions=["agent:execute", "analytics:read", "sql:generate"],
        tools=[
            AgentToolSpec(name="anomaly_detector", description="Computes Z-score anomalies across numeric series", required_permission="analytics:read"),
            AgentToolSpec(name="sql_generator", description="Generates safe read-only SQL queries from table schemas", required_permission="sql:generate"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="reasoning", min_context_tokens=16384),
        policy=AgentPolicy(timeout_seconds=45.0, max_retries=2),
        use_in=["/chat", "/analytics", "/agents"],
        example_task="Analyze Q3 metrics: Revenue +28%, Churn 5%, NPS 72.",
        input_schema_summary={"task": "str", "data": "dict", "context": "str"},
        output_schema_summary={"answer": "str", "anomalies": "dict?", "tokens_used": "int"},
    ),
    "code": AgentSpec(
        type="code",
        folder="code-agent",
        name="Code Assistant Agent",
        version="2.0.0",
        category="Engineering",
        responsibility="Generate, review, debug, refactor, and write unit tests for typed production software.",
        description="Writes clean type-annotated code, identifies security/logic defects, refactors implementations, and creates automated test suites.",
        icon="💻",
        temperature=0.1,
        permissions=["agent:execute", "code:generate", "code:review"],
        tools=[
            AgentToolSpec(name="code_extractor", description="Extracts cleanly delimited code blocks per target language", required_permission="code:generate"),
            AgentToolSpec(name="test_scaffolder", description="Generates unit tests covering happy, edge, and error cases", required_permission="code:generate"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="coding", min_context_tokens=32768),
        policy=AgentPolicy(timeout_seconds=60.0, max_retries=2),
        use_in=["/chat", "/agents"],
        example_task="Write a resilient TypeScript HTTP client helper with bounded retries.",
        input_schema_summary={"task": "str", "data.language": "str", "context": "str"},
        output_schema_summary={"code": "str", "language": "str", "full_response": "str", "tokens_used": "int"},
    ),
    "critic": AgentSpec(
        type="critic",
        folder="critic-agent",
        name="Consensus Critic Agent",
        version="2.0.0",
        category="Validation",
        responsibility="Score candidate solutions across accuracy, completeness, clarity, safety, and actionability with structured revision guidance.",
        description="Evaluates artifacts on a 0-10 rubric, detects gaps or risks, returns verdict (approved/needs_revision/rejected), and supplies revised outputs.",
        icon="🔎",
        temperature=0.1,
        permissions=["agent:execute", "quality:review"],
        tools=[
            AgentToolSpec(name="rubric_scorer", description="Evaluates 5 weighted quality dimensions via JSON schema", required_permission="quality:review"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="reasoning", requires_json=True),
        policy=AgentPolicy(timeout_seconds=45.0, max_retries=2),
        use_in=["/chat", "/workflows", "/agents"],
        example_task="Review this REST API design for security and error-handling completeness.",
        input_schema_summary={"task": "str (content)", "context": "str", "data.domain": "str"},
        output_schema_summary={"overall_score": "float", "verdict": "str", "passed": "bool", "suggestions": "list[str]"},
    ),
    "knowledge": AgentSpec(
        type="knowledge",
        folder="knowledge-agent",
        name="Knowledge RAG Agent",
        version="2.0.0",
        category="Research",
        responsibility="Answer questions strictly grounded in provided documents and knowledge bases with explicit inline citations.",
        description="Retrieves grounded passages, synthesizes faithful answers citing [Doc N], and avoids unsupported speculation.",
        icon="📚",
        temperature=0.1,
        permissions=["agent:execute", "knowledge:read"],
        tools=[
            AgentToolSpec(name="citation_extractor", description="Maps [Doc N] inline references to source metadata", required_permission="knowledge:read"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="longcontext", min_context_tokens=32768),
        policy=AgentPolicy(timeout_seconds=45.0, max_retries=2),
        use_in=["/chat", "/workspace", "/agents"],
        example_task="What does this architecture brief specify for JWT token rotation?",
        input_schema_summary={"task": "str", "documents": "list[str]"},
        output_schema_summary={"answer": "str", "sources": "list[dict]", "tokens_used": "int"},
    ),
    "memory": AgentSpec(
        type="memory",
        folder="memory-agent",
        name="Memory Agent",
        version="2.0.0",
        category="Core",
        responsibility="Store, rank, summarize, and recall short-term working and persistent long-term user/session memories.",
        description="Persists weighted memory entries to disk, recalls top relevant facts for follow-ups, and generates concise memory digests.",
        icon="🧠",
        temperature=0.2,
        permissions=["agent:execute", "memory:read", "memory:write"],
        tools=[
            AgentToolSpec(name="memory_store", description="Persists and retrieves working and long-term memories", required_permission="memory:write", read_only=False),
            AgentToolSpec(name="memory_summarizer", description="Summarizes recent episodic working memory entries", required_permission="memory:read"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="summarization"),
        policy=AgentPolicy(timeout_seconds=30.0, max_retries=1),
        use_in=["/chat", "/memory", "/agents"],
        example_task="Remember that we deploy AI services on Kubernetes.",
        input_schema_summary={"task": "str", "context": "str (optional write)"},
        output_schema_summary={"answer": "str", "memories": "list[dict]"},
    ),
    "planner": AgentSpec(
        type="planner",
        folder="planner-agent",
        name="Task Planner Agent",
        version="2.0.0",
        category="Core",
        responsibility="Decompose complex multi-step objectives into dependency-ordered subtasks assigned to specialized agents.",
        description="Produces DAG-compatible JSON execution plans with task priorities, dependencies, roles, and failure replanning.",
        icon="📋",
        temperature=0.2,
        permissions=["agent:execute", "workflow:plan"],
        tools=[
            AgentToolSpec(name="dag_decomposer", description="Generates dependency-ordered subtask execution graphs", required_permission="workflow:plan"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="planning", requires_json=True),
        policy=AgentPolicy(timeout_seconds=50.0, max_retries=2),
        use_in=["/workflows", "/chat", "/agents"],
        example_task="Create a multi-agent plan to build an offline-ready agricultural advisory platform.",
        input_schema_summary={"task": "str (goal)", "context": "str", "max_steps": "int"},
        output_schema_summary={"plan_id": "str", "subtasks": "list[dict]", "execution_order": "list[str]"},
    ),
    "reasoning": AgentSpec(
        type="reasoning",
        folder="reasoning-agent",
        name="Reasoning Agent",
        version="2.0.0",
        category="Core",
        responsibility="Apply structured Chain-of-Thought, ReAct, Tree-of-Thought, Socratic, or Self-Consistency strategies to complex trade-offs.",
        description="Evaluates multi-factor engineering and strategic decisions using explicit evidence, steps, and clear conclusions.",
        icon="🤔",
        temperature=0.2,
        permissions=["agent:execute", "reasoning:run"],
        tools=[
            AgentToolSpec(name="strategy_selector", description="Executes CoT, ReAct, Tree, or Self-Consistency passes", required_permission="reasoning:run"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="reasoning", min_context_tokens=16384),
        policy=AgentPolicy(timeout_seconds=60.0, max_retries=2),
        use_in=["/chat", "/storage/ai", "/agents"],
        example_task="Compare modular monolith vs microservices for an early-stage AI SaaS platform.",
        input_schema_summary={"task": "str", "strategy": "str", "context": "str"},
        output_schema_summary={"answer": "str", "conclusion": "str", "steps": "list[dict]"},
    ),
    "recommendation": AgentSpec(
        type="recommendation",
        folder="recommendation-agent",
        name="Recommendation Agent",
        version="2.0.0",
        category="Data",
        responsibility="Rank candidate items, tools, or strategies against a query using dense/lexical semantic similarity and rationale synthesis.",
        description="Scores candidates via gateway embeddings (with deterministic TF-cosine fallback) and explains top matches concisely.",
        icon="⭐",
        temperature=0.2,
        permissions=["agent:execute", "embeddings:read"],
        tools=[
            AgentToolSpec(name="similarity_ranker", description="Ranks candidates by embedding cosine similarity", required_permission="embeddings:read"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="general"),
        policy=AgentPolicy(timeout_seconds=35.0, max_retries=2),
        use_in=["/chat", "/agents"],
        example_task="Recommend the best vector database option for low-latency metadata filtering.",
        input_schema_summary={"task": "str (query)", "documents": "list[str]", "top_k": "int"},
        output_schema_summary={"recommendations": "list[dict]", "total_candidates": "int"},
    ),
    "report": AgentSpec(
        type="report",
        folder="report-agent",
        name="Report Generator Agent",
        version="2.0.0",
        category="Reports",
        responsibility="Compile executive-ready Markdown reports combining Executive Summary, Key Findings, Risk Analysis, and Recommendations.",
        description="Transforms heterogeneous datasets, metrics, and analysis context into clean structured reports and bulleted insights.",
        icon="📄",
        temperature=0.3,
        permissions=["agent:execute", "reports:generate"],
        tools=[
            AgentToolSpec(name="markdown_formatter", description="Structures report sections, tables, and highlights", required_permission="reports:generate"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="creative", min_context_tokens=16384),
        policy=AgentPolicy(timeout_seconds=60.0, max_retries=2),
        use_in=["/reports", "/chat", "/analytics", "/agents"],
        example_task="Generate a technical readiness report from platform test metrics.",
        input_schema_summary={"task": "str (title)", "data": "dict", "context": "str"},
        output_schema_summary={"content": "str", "title": "str", "word_count": "int"},
    ),
    "research": AgentSpec(
        type="research",
        folder="research-agent",
        name="Research Agent",
        version="2.0.0",
        category="Research",
        responsibility="Synthesize multi-source research briefs, separate evidence from analysis, compare alternatives, and suggest follow-up investigations.",
        description="Produces cited multi-depth research syntheses ([Source N]) and structured side-by-side comparisons.",
        icon="🔍",
        temperature=0.2,
        permissions=["agent:execute", "research:read"],
        tools=[
            AgentToolSpec(name="source_synthesizer", description="Cross-references provided source documents with [Source N] citations", required_permission="research:read"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="longcontext", min_context_tokens=32768),
        policy=AgentPolicy(timeout_seconds=60.0, max_retries=2),
        use_in=["/chat", "/workspace", "/agents"],
        example_task="Synthesize trade-offs in solar-powered drip irrigation telemetry for small farms.",
        input_schema_summary={"task": "str", "documents": "list[str]", "data.depth": "str"},
        output_schema_summary={"research": "str", "follow_ups": "list[str]", "source_count": "int"},
    ),
    "search": AgentSpec(
        type="search",
        folder="search-agent",
        name="Smart Search Agent",
        version="2.0.0",
        category="Research",
        responsibility="Perform fast BM25 + semantic hybrid ranking over document collections and synthesize grounded cited answers.",
        description="Scores candidate chunks with BM25 term weighting and produces [Result N]-cited answers strictly from top hits.",
        icon="🔎",
        temperature=0.1,
        permissions=["agent:execute", "search:read"],
        tools=[
            AgentToolSpec(name="bm25_retriever", description="Ranks local document passages with normalized BM25 scoring", required_permission="search:read"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="general"),
        policy=AgentPolicy(timeout_seconds=35.0, max_retries=2),
        use_in=["/search", "/storage/search", "/agents"],
        example_task="Find all mentions of rate limiting and retry policies in the gateway docs.",
        input_schema_summary={"task": "str (query)", "documents": "list[str]", "top_k": "int"},
        output_schema_summary={"answer": "str", "hits": "list[dict]"},
    ),
    "summarizer": AgentSpec(
        type="summarizer",
        folder="summarizer-agent",
        name="Summarizer Agent",
        version="2.0.0",
        category="Reports",
        responsibility="Compress long texts using Stuff, Map-Reduce, Refine, Bullet, or Abstractive strategies while preserving critical facts.",
        description="Supports bounded word targets, focus topics, keyword extraction, and compression ratio metrics.",
        icon="✍️",
        temperature=0.2,
        permissions=["agent:execute", "summarize:run"],
        tools=[
            AgentToolSpec(name="chunk_reducer", description="Splits oversized text for Map-Reduce / Refine summarization", required_permission="summarize:run"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="summarization", min_context_tokens=16384),
        policy=AgentPolicy(timeout_seconds=55.0, max_retries=2),
        use_in=["/chat", "/workspace", "/storage/ai", "/agents"],
        example_task="Summarize this 10-page architecture document in 150 words.",
        input_schema_summary={"task": "str (text)", "strategy": "str", "data.max_words": "int"},
        output_schema_summary={"summary": "str", "keywords": "list[str]", "compression": "float"},
    ),
    "validator": AgentSpec(
        type="validator",
        folder="validator-agent",
        name="Validator Agent",
        version="2.0.0",
        category="Validation",
        responsibility="Verify factual consistency, safety, hallucination risk, and JSON schema conformance before outputs are finalized.",
        description="Runs deterministic JSON Schema checks alongside LLM factual & safety verification, returning structured pass/warn/fail verdicts.",
        icon="✅",
        temperature=0.1,
        permissions=["agent:execute", "validate:run"],
        tools=[
            AgentToolSpec(name="schema_validator", description="Validates JSON structure and required keys deterministically", required_permission="validate:run"),
            AgentToolSpec(name="safety_verifier", description="Checks claims for hallucination markers and policy violations", required_permission="validate:run"),
        ],
        model_requirements=AgentModelRequirements(default_model="auto", preferred_task_type="reasoning", requires_json=True),
        policy=AgentPolicy(timeout_seconds=40.0, max_retries=2),
        use_in=["/chat", "/workflows", "/agents"],
        example_task="Validate this deployment checklist for factual accuracy and missing safety checks.",
        input_schema_summary={"task": "str (content)", "context": "str", "data.schema": "dict?"},
        output_schema_summary={"valid": "bool", "passed": "bool", "score": "int", "verdict": "str", "issues": "list[dict]"},
    ),
}


def _apply_override(spec: AgentSpec) -> AgentSpec:
    override = get_config_override(spec.type)
    if not override:
        return spec

    data = spec.model_dump()
    if override.get("enabled") is not None:
        data["enabled"] = bool(override["enabled"])
    if override.get("temperature") is not None:
        data["temperature"] = float(override["temperature"])
    if override.get("permissions") is not None:
        data["permissions"] = list(override["permissions"])
    if override.get("default_model"):
        data["model_requirements"]["default_model"] = str(override["default_model"])
    if override.get("timeout_seconds") is not None:
        data["policy"]["timeout_seconds"] = float(override["timeout_seconds"])
    if override.get("max_retries") is not None:
        data["policy"]["max_retries"] = int(override["max_retries"])
    return AgentSpec.model_validate(data)


def list_registered_agents(*, include_metrics: bool = True) -> list[dict[str, Any]]:
    metrics_map: dict[str, dict[str, Any]] = {}
    if include_metrics:
        metrics = get_agent_metrics()
        metrics_map = {m["agent_type"]: m for m in metrics.get("by_agent", [])}

    results: list[dict[str, Any]] = []
    for agent_type, base_spec in _BASE_SPECS.items():
        spec = _apply_override(base_spec)
        item = spec.model_dump()
        m = metrics_map.get(agent_type)
        item["metrics"] = m or {
            "agent_type": agent_type,
            "total_runs": 0,
            "success_runs": 0,
            "failed_runs": 0,
            "total_tokens": 0,
            "total_cost_usd": 0.0,
            "avg_duration_ms": 0.0,
            "success_rate": 0.0,
            "last_run_at": None,
        }
        results.append(item)
    return results


def get_registered_agent(agent_type: str) -> AgentSpec | None:
    base_spec = _BASE_SPECS.get(agent_type)
    if not base_spec:
        return None
    return _apply_override(base_spec)


def update_agent_config(agent_type: str, patch: AgentConfigPatch | dict[str, Any]) -> AgentSpec | None:
    if agent_type not in _BASE_SPECS:
        return None
    validated = patch if isinstance(patch, AgentConfigPatch) else AgentConfigPatch.model_validate(patch)
    upsert_config_override(agent_type, validated.model_dump(exclude_none=True))
    return get_registered_agent(agent_type)


def _load_agent_module(folder: str):
    agent_path = _AGENTS_DIR / folder / "agent.py"
    if not agent_path.exists():
        raise ImportError(f"Agent implementation missing at {agent_path}")
    module_name = f"nexus_specialist_{folder.replace('-', '_')}"
    if module_name in sys.modules:
        return sys.modules[module_name]
    spec = importlib.util.spec_from_file_location(module_name, str(agent_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Unable to build module spec for {agent_path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = mod
    try:
        spec.loader.exec_module(mod)
    except Exception:
        sys.modules.pop(module_name, None)
        raise
    return mod


def execute_registered_agent(
    agent_type: str,
    payload: AgentInput | dict[str, Any],
    *,
    user_id: str | None = None,
    org_id: str | None = None,
    persist: bool = True,
) -> AgentExecutionResult:
    spec = get_registered_agent(agent_type)
    if spec is None:
        raise KeyError(f"Unknown agent type '{agent_type}'")
    mod = _load_agent_module(spec.folder)
    if hasattr(mod, "create_agent"):
        agent = mod.create_agent(spec=spec)
        return agent.execute(payload, user_id=user_id, org_id=org_id, persist=persist)
    raise RuntimeError(f"Agent module '{spec.folder}' does not expose create_agent()")


def get_recent_executions(
    *,
    agent_type: str | None = None,
    status: str | None = None,
    limit: int = 50,
    org_id: str | None = None,
) -> list[dict[str, Any]]:
    return list_executions(agent_type=agent_type, status=status, limit=limit, org_id=org_id)
