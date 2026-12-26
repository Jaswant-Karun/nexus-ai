"""Reproducible, deduplicated, documented datasets for NEXUS AI's 7 specialized models."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class DatasetInfo:
    name: str
    source: str
    license: str
    collection_method: str
    limitations: str
    examples_count: int


INTENT_CLASSES = [
    "research",
    "analysis",
    "comparison",
    "planning",
    "recommendation",
    "problem_solving",
    "code_generation",
    "code_review",
    "document_analysis",
    "summarization",
    "report_generation",
    "knowledge_retrieval",
    "data_analysis",
    "learning_explanation",
]

DOMAIN_CLASSES = [
    "technology",
    "software_engineering",
    "artificial_intelligence",
    "business",
    "research",
    "education",
    "healthcare",
    "finance",
    "engineering",
    "data_science",
    "cybersecurity",
    "general_problem_solving",
]

COMPLEXITY_CLASSES = ["simple", "moderate", "complex", "expert"]

AGENT_CLASSES = [
    "planner",
    "research",
    "search",
    "reasoning",
    "knowledge",
    "memory",
    "recommendation",
    "critic",
    "validator",
    "report",
    "analytics",
    "code",
    "summarizer",
]

WORKFLOW_PATTERNS = [
    "sequential_basic",
    "parallel_research_analysis",
    "conditional_code_review",
    "rag_grounded_report",
    "full_awse_pipeline",
]


def _dedupe(rows: list[tuple[str, Any]]) -> list[tuple[str, Any]]:
    seen: set[str] = set()
    out: list[tuple[str, Any]] = []
    for text, label in rows:
        key = " ".join(text.lower().split())
        if key not in seen:
            seen.add(key)
            out.append((text.strip(), label))
    return out


def get_intent_dataset() -> tuple[list[tuple[str, str]], DatasetInfo]:
    raw: list[tuple[str, str]] = [
        # research
        ("Investigate recent peer-reviewed methods for battery thermal management", "research"),
        ("Research regulatory requirements for telemedicine clinics in rural regions", "research"),
        ("Find scholarly literature on federated learning privacy guarantees", "research"),
        ("Explore current benchmarks for quantized CPU language models", "research"),
        ("Look up clinical trial outcomes for remote patient monitoring", "research"),
        ("Gather evidence on solar microgrid reliability in coastal towns", "research"),
        # analysis
        ("Analyze the bottlenecks in our PostgreSQL query execution plan", "analysis"),
        ("Examine why customer churn increased in Q3 across enterprise accounts", "analysis"),
        ("Break down the root causes of high memory usage in the worker service", "analysis"),
        ("Evaluate the risk factors in our supply chain logistics network", "analysis"),
        ("Assess the security posture of our JWT authentication middleware", "analysis"),
        ("Inspect failure modes in the distributed Redis rate limiter", "analysis"),
        # comparison
        ("Compare PostgreSQL vs Qdrant for hybrid metadata and vector filtering", "comparison"),
        ("Contrast logistic regression and random forest for tabular credit scoring", "comparison"),
        ("Compare Next.js App Router and FastAPI for SSE streaming latency", "comparison"),
        ("Which is better between Docker Compose and Kubernetes for a single node", "comparison"),
        ("Compare Apache-2.0 and MIT licenses for commercial AI distribution", "comparison"),
        ("Evaluate trade-offs between Q4_K_M and Q8_0 GGUF quantization", "comparison"),
        # planning
        ("Create a 6-month roadmap to launch an offline healthcare scheduling app", "planning"),
        ("Plan the migration from cloud APIs to a self-hosted local inference stack", "planning"),
        ("Design a step-by-step sprint plan for building the RAG pipeline", "planning"),
        ("Outline a disaster recovery plan for PostgreSQL database backups", "planning"),
        ("Schedule milestones for rolling out RBAC across web and mobile apps", "planning"),
        ("Build an implementation plan for multi-agent workflow orchestration", "planning"),
        # recommendation
        ("Recommend the best CPU-efficient model for a 16GB RAM laptop", "recommendation"),
        ("Suggest an optimal database indexing strategy for conversation logs", "recommendation"),
        ("Which architecture should we choose for offline mobile sync", "recommendation"),
        ("Advise on the best authentication flow for enterprise B2B tenants", "recommendation"),
        ("Recommend cost-effective clinic appointment reminder workflows", "recommendation"),
        ("Propose the strongest validation strategy for medical intake forms", "recommendation"),
        # problem_solving
        ("Fix the port 5432 collision between native PostgreSQL and Docker", "problem_solving"),
        ("Solve why the backend container restarts with ModuleNotFoundError", "problem_solving"),
        ("Troubleshoot why Redis returns ECONNREFUSED inside Docker containers", "problem_solving"),
        ("Resolve the CORS preflight failure between mobile webview and gateway", "problem_solving"),
        ("Debug why workflow DAG execution hangs on parallel branches", "problem_solving"),
        ("Diagnose why Qdrant healthcheck fails inside minimal container images", "problem_solving"),
        # code_generation
        ("Write a Python function to validate a DAG for circular dependencies", "code_generation"),
        ("Implement a TypeScript middleware for strict CORS origin checking", "code_generation"),
        ("Create a FastAPI endpoint for streaming Server-Sent Events", "code_generation"),
        ("Generate a SQL migration to add user preferences JSONB column", "code_generation"),
        ("Write a Flutter widget for displaying responsive workflow steps", "code_generation"),
        ("Implement a bounded semaphore concurrency limiter in Python", "code_generation"),
        # code_review
        ("Review this authentication handler for timing attacks and token leaks", "code_review"),
        ("Audit our Prisma schema for missing foreign key indexes", "code_review"),
        ("Check this Python file for SSRF vulnerabilities in URL fetching", "code_review"),
        ("Inspect this React component for unnecessary re-renders and memory leaks", "code_review"),
        ("Review our Docker Compose file for hardcoded secrets or weak defaults", "code_review"),
        ("Audit this SQL query builder for injection risks", "code_review"),
        # document_analysis
        ("Extract key compliance obligations from the uploaded HIPAA PDF", "document_analysis"),
        ("Parse the uploaded CSV invoice ledger and flag duplicate entries", "document_analysis"),
        ("Analyze the attached Markdown architecture spec for missing sections", "document_analysis"),
        ("Read the uploaded DOCX contract and list termination clauses", "document_analysis"),
        ("Inspect the uploaded JSON schema and identify required fields", "document_analysis"),
        ("Examine the uploaded clinical protocol document for safety checks", "document_analysis"),
        # summarization
        ("Summarize this 20-page engineering postmortem into five bullet points", "summarization"),
        ("Give me a concise TLDR of today's workflow execution logs", "summarization"),
        ("Condense the meeting transcript into key decisions and action items", "summarization"),
        ("Provide an executive summary of the quarterly security audit", "summarization"),
        ("Summarize the main findings from the retrieved knowledge chunks", "summarization"),
        ("Write a brief abstract of our local model benchmark results", "summarization"),
        # report_generation
        ("Generate a formal feasibility report for a clinic appointment platform", "report_generation"),
        ("Produce a comprehensive security audit report with remediation steps", "report_generation"),
        ("Create a printable PDF project status report for stakeholders", "report_generation"),
        ("Compile a technical evaluation report comparing our trained classifiers", "report_generation"),
        ("Draft a quarterly reliability and SLA compliance report", "report_generation"),
        ("Generate an executive readiness report for offline deployment", "report_generation"),
        # knowledge_retrieval
        ("Find all stored documents mentioning Qdrant hybrid search configuration", "knowledge_retrieval"),
        ("Retrieve our project memory regarding JWT token rotation policies", "knowledge_retrieval"),
        ("Search the knowledge graph for entities connected to nexus-worker", "knowledge_retrieval"),
        ("Look up internal documentation on Prisma baseline migrations", "knowledge_retrieval"),
        ("Fetch stored notes about clinic privacy requirements from project memory", "knowledge_retrieval"),
        ("Query our indexed knowledge base for ONNX runtime guidelines", "knowledge_retrieval"),
        # data_analysis
        ("Calculate precision, recall, and F1 score from the confusion matrix", "data_analysis"),
        ("Compute monthly token usage trends and p95 latency from telemetry", "data_analysis"),
        ("Analyze revenue cohort retention across the last six quarters", "data_analysis"),
        ("Run statistical anomaly detection on workflow failure rates", "data_analysis"),
        ("Aggregate patient no-show rates by clinic appointment time slot", "data_analysis"),
        ("Evaluate feature importance in the churn prediction dataset", "data_analysis"),
        # learning_explanation
        ("Explain how TF-IDF and BM25 differ in information retrieval", "learning_explanation"),
        ("Teach me how directed acyclic graphs prevent workflow cycles", "learning_explanation"),
        ("Explain what Q4_K_M quantization means for CPU memory usage", "learning_explanation"),
        ("How does calibrated logistic regression produce probability scores", "learning_explanation"),
        ("Explain the difference between micro F1 and macro F1 in multi-label ML", "learning_explanation"),
        ("Walk me through how HTTP-only cookies protect browser sessions", "learning_explanation"),
    ]
    data = _dedupe(raw)
    info = DatasetInfo(
        name="nexus_intent_v1",
        source="NEXUS Curated Synthetic + Platform Task Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Curated representative prompts across 14 NEXUS intent classes, deduplicated",
        limitations="Synthetic curated corpus; does not replace real production user logs",
        examples_count=len(data),
    )
    return data, info


def get_domain_dataset() -> tuple[list[tuple[str, list[str]]], DatasetInfo]:
    raw: list[tuple[str, list[str]]] = [
        ("Build a HIPAA-compliant patient appointment scheduler for small clinics", ["healthcare", "software_engineering"]),
        ("Train a fraud detection classifier on credit card transaction logs", ["finance", "data_science", "artificial_intelligence"]),
        ("Design a zero-trust RBAC and JWT authentication architecture", ["cybersecurity", "software_engineering", "technology"]),
        ("Analyze Q4 SaaS recurring revenue, CAC, and enterprise churn", ["business", "finance", "data_science"]),
        ("Evaluate quantized GGUF inference latency on Intel Core i5 CPUs", ["artificial_intelligence", "technology", "engineering"]),
        ("Create an interactive curriculum to teach graph algorithms to students", ["education", "software_engineering"]),
        ("Synthesize peer-reviewed clinical studies on remote ECG monitoring", ["healthcare", "research"]),
        ("Optimize thermal dissipation in compact embedded robotics enclosures", ["engineering", "technology"]),
        ("Compare SQL indexing strategies for high-throughput financial ledgers", ["finance", "software_engineering", "technology"]),
        ("Conduct a systematic literature review on RAG reranking metrics", ["research", "artificial_intelligence", "data_science"]),
        ("Develop a cybersecurity incident response playbook for ransomware", ["cybersecurity", "business"]),
        ("How should a small team prioritize product features with limited budget", ["business", "general_problem_solving"]),
        ("Troubleshoot why Docker containers cannot resolve internal DNS names", ["software_engineering", "technology"]),
        ("Explain linear algebra eigenvalues for undergraduate machine learning", ["education", "data_science", "artificial_intelligence"]),
        ("Design a clinical triage decision tree for rural health workers", ["healthcare", "general_problem_solving"]),
        ("Forecast cash flow runway and hiring budget for a seed-stage startup", ["business", "finance"]),
        ("Implement AES-256 encryption at rest for medical document storage", ["cybersecurity", "healthcare", "software_engineering"]),
        ("Benchmark precision@k and MRR across local BM25 and dense retrieval", ["artificial_intelligence", "data_science", "research"]),
        ("Plan a solar microgrid battery sizing study for engineering students", ["engineering", "education"]),
        ("Organize daily personal tasks and resolve scheduling conflicts", ["general_problem_solving"]),
        ("Build an automated unit test suite for FastAPI REST endpoints", ["software_engineering", "technology"]),
        ("Research regulatory compliance for AI medical diagnostic assistants", ["healthcare", "research", "artificial_intelligence"]),
        ("Analyze portfolio risk-adjusted returns using Sharpe ratio metrics", ["finance", "data_science"]),
        ("Design an enterprise knowledge graph for internal R&D teams", ["technology", "research", "business"]),
        ("Audit password hashing and session cookie security in web apps", ["cybersecurity", "software_engineering"]),
        ("Create a study guide for AP Biology cellular respiration", ["education", "research"]),
        ("Evaluate structural load tolerances for modular aluminum frames", ["engineering"]),
        ("Compare cloud vs on-device inference trade-offs for mobile apps", ["artificial_intelligence", "technology", "software_engineering"]),
        ("Formulate a go-to-market pricing strategy for B2B analytics tools", ["business", "finance"]),
        ("Resolve a conflict between two team schedules and resource constraints", ["general_problem_solving", "business"]),
        ("Detect anomalies in hospital ICU telemetry time-series streams", ["healthcare", "data_science", "artificial_intelligence"]),
        ("Explain OWASP Top 10 vulnerabilities to junior backend developers", ["cybersecurity", "education", "software_engineering"]),
        ("Model supply chain inventory replenishment under demand uncertainty", ["business", "engineering", "data_science"]),
        ("Design a reproducible ML experiment tracking pipeline in Python", ["artificial_intelligence", "data_science", "software_engineering"]),
        ("Investigate lithium-ion degradation under fast charging cycles", ["engineering", "research"]),
        ("Summarize key takeaways from a general project kickoff meeting", ["general_problem_solving", "business"]),
    ]
    data = _dedupe(raw)
    info = DatasetInfo(
        name="nexus_domain_multi_v1",
        source="NEXUS Curated Multi-Label Domain Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Multi-label domain annotations across 12 NEXUS domains, deduplicated",
        limitations="Compact curated multi-label set; expand with domain-reviewed examples over time",
        examples_count=len(data),
    )
    return data, info


def get_complexity_dataset() -> tuple[list[tuple[str, str]], DatasetInfo]:
    raw: list[tuple[str, str]] = [
        # simple (note: includes a long-ish simple prompt so length != complexity)
        ("What is the default port for PostgreSQL?", "simple"),
        ("Summarize this short paragraph in one sentence.", "simple"),
        ("Define HTTP status code 401.", "simple"),
        ("List three primary colors.", "simple"),
        ("Please kindly tell me the exact command to check the current version of Python installed on my Windows computer today, thank you very much.", "simple"),
        ("Convert 1024 megabytes to gigabytes.", "simple"),
        # moderate
        ("Compare PostgreSQL and Redis for storing user session metadata with pros and cons.", "moderate"),
        ("Write a Python function to validate email addresses and add two unit tests.", "moderate"),
        ("Summarize the uploaded Q3 report and highlight three action items for engineering.", "moderate"),
        ("Diagnose why Docker Compose fails on port 5432 and suggest a safe fix.", "moderate"),
        ("Recommend a lightweight CPU model for 16GB RAM with memory estimates.", "moderate"),
        ("Explain how calibrated logistic regression works with an example.", "moderate"),
        # complex
        ("Design a low-cost AI healthcare appointment platform for small clinics including architecture, risks, privacy requirements, and roadmap.", "complex"),
        ("Build a multi-step RAG pipeline with PDF parsing, local embeddings, Qdrant indexing, hybrid search, and source citations.", "complex"),
        ("Audit our authentication, RBAC, API token hashing, and session refresh lifecycle and produce a prioritized remediation plan.", "complex"),
        ("Create a workflow orchestration plan that runs research and analytics in parallel, validates outputs, and generates a PDF report.", "complex"),
        ("Evaluate trade-offs between on-device NPU inference and server CPU inference across latency, privacy, memory, and offline reliability.", "complex"),
        ("Design a database migration strategy from seeded prototypes to strict multi-tenant PostgreSQL isolation without downtime.", "complex"),
        # expert
        ("Architect an offline-first multi-agent intelligence engine with custom trained classifiers, bounded CPU concurrency, typed message bus, DAG cycle prevention, critic/validator loops, and reproducible evaluation benchmarks.", "expert"),
        ("Design a distributed fault-tolerant workflow execution engine with idempotency keys, exponential backoff, worker crash recovery, conditional branching, and strict tenant isolation across PostgreSQL and Redis.", "expert"),
        ("Formulate an end-to-end zero-trust security architecture covering hardware-backed mobile biometrics, rotating short-lived JWTs, hashed scoped API tokens, SSRF-hardened retrieval, and immutable audit trails.", "expert"),
        ("Build a reproducible ML training and evaluation pipeline for 7 coordinated models under a 16GB RAM CPU-only constraint with leakage prevention, calibration, ONNX export, and deterministic fallbacks.", "expert"),
        ("Analyze the clinical, regulatory (HIPAA), architectural, financial, and operational feasibility of deploying an autonomous triage platform across 50 rural clinics with intermittent connectivity.", "expert"),
        ("Design a hybrid vector-graph knowledge engine combining Qdrant dense+BM25 retrieval, PostgreSQL entity-relationship traversal, cross-encoder reranking, and provenance-verified citation synthesis.", "expert"),
    ]
    data = _dedupe(raw)
    info = DatasetInfo(
        name="nexus_complexity_v1",
        source="NEXUS Curated Complexity Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Annotated across 4 complexity tiers using structural + semantic cues",
        limitations="Includes counter-examples for long simple prompts; expand with real task traces",
        examples_count=len(data),
    )
    return data, info


def get_agent_selection_dataset() -> tuple[list[tuple[str, list[str]]], DatasetInfo]:
    raw: list[tuple[str, list[str]]] = [
        ("Write a Python DAG validator and review it for edge cases", ["planner", "code", "critic", "validator"]),
        ("Research clinical privacy laws and generate an executive feasibility report", ["planner", "research", "reasoning", "recommendation", "critic", "validator", "report"]),
        ("Search our uploaded PDFs and summarize key compliance risks", ["knowledge", "summarizer", "validator"]),
        ("Analyze monthly token usage and error rates from telemetry data", ["analytics", "reasoning", "report"]),
        ("Compare three database architectures and recommend the best option", ["planner", "research", "reasoning", "recommendation", "critic"]),
        ("Recall our previous project decisions from long-term memory", ["memory", "knowledge"]),
        ("Summarize today's workflow execution logs briefly", ["summarizer"]),
        ("Debug a failing FastAPI endpoint and write a regression test", ["code", "reasoning", "validator"]),
        ("Investigate market competitors via search and synthesize a strategy", ["planner", "search", "research", "recommendation", "report"]),
        ("Audit our SQL queries for performance bottlenecks and index usage", ["analytics", "code", "critic"]),
        ("Answer a question grounded in uploaded engineering specifications", ["knowledge", "reasoning", "validator"]),
        ("Plan a 6-month product launch roadmap with milestones and risks", ["planner", "reasoning", "recommendation", "critic", "report"]),
        ("Review this generated report for contradictions and unsupported claims", ["critic", "validator"]),
        ("Retrieve saved project notes and summarize open tasks", ["memory", "summarizer"]),
        ("Build a Flutter responsive dashboard component and verify constraints", ["code", "validator"]),
        ("Analyze clinic appointment no-show trends and recommend interventions", ["analytics", "reasoning", "recommendation", "report"]),
        ("Find relevant research papers and produce a concise literature summary", ["search", "research", "summarizer"]),
        ("Evaluate two ML classifiers on F1 score and latency trade-offs", ["analytics", "reasoning", "recommendation"]),
        ("Verify schema compliance and numerical totals in a financial report", ["analytics", "validator"]),
        ("Synthesize a complex multi-domain architecture proposal with review", ["planner", "research", "reasoning", "recommendation", "critic", "validator", "report"]),
        ("Look up entity relationships in the knowledge graph", ["knowledge", "search"]),
        ("Store user preferences and summarize session context", ["memory", "summarizer"]),
        ("Inspect authentication middleware for RBAC bypasses", ["code", "critic", "validator"]),
        ("Generate a formal PDF incident postmortem report", ["planner", "reasoning", "critic", "validator", "report"]),
    ]
    data = _dedupe(raw)
    info = DatasetInfo(
        name="nexus_agent_selection_v1",
        source="NEXUS Agent Registry Selection Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Annotated over all 13 NEXUS specialist agents",
        limitations="Curated multi-label mapping; AWSE retains final permission & DAG validation",
        examples_count=len(data),
    )
    return data, info


def get_workflow_planning_dataset() -> tuple[list[tuple[str, str]], DatasetInfo]:
    raw: list[tuple[str, str]] = [
        ("Summarize this short note in three bullet points", "sequential_basic"),
        ("Explain what a database index is", "sequential_basic"),
        ("Recall my project preferences from memory", "sequential_basic"),
        ("Classify this single support ticket", "sequential_basic"),
        ("Give me a brief definition of JWT authentication", "sequential_basic"),
        ("Translate these three sentences into plain English", "sequential_basic"),
        ("Explain how HTTP status 401 differs from 403", "sequential_basic"),
        ("Summarize today's short standup meeting notes", "sequential_basic"),
        ("Research industry benchmarks and analyze our telemetry in parallel", "parallel_research_analysis"),
        ("Compare PostgreSQL and Qdrant across latency, scaling, and cost", "parallel_research_analysis"),
        ("Gather market research and financial metrics simultaneously", "parallel_research_analysis"),
        ("Investigate competitor pricing while analyzing churn cohorts", "parallel_research_analysis"),
        ("Collect clinical studies and benchmark API latency at the same time", "parallel_research_analysis"),
        ("Compare Docker Compose and Kubernetes while reviewing cost metrics", "parallel_research_analysis"),
        ("Run parallel research on HIPAA rules and clinic operational costs", "parallel_research_analysis"),
        ("Analyze revenue trends alongside competitor feature research", "parallel_research_analysis"),
        ("Write a Python DAG validator and review it for security issues", "conditional_code_review"),
        ("Implement a FastAPI auth middleware and run critic review", "conditional_code_review"),
        ("Debug this SQL query and validate edge cases", "conditional_code_review"),
        ("Refactor the Flutter API client and check for errors", "conditional_code_review"),
        ("Review this TypeScript route handler for RBAC bypasses and fix it", "conditional_code_review"),
        ("Write a Python concurrency limiter and audit thread safety", "conditional_code_review"),
        ("Check this database migration script for foreign key errors", "conditional_code_review"),
        ("Implement password hashing and validate against timing attacks", "conditional_code_review"),
        ("Analyze the uploaded HIPAA PDF and generate a compliance report", "rag_grounded_report"),
        ("Retrieve knowledge base docs on Qdrant and write a summary report", "rag_grounded_report"),
        ("Extract requirements from uploaded DOCX and compile a report", "rag_grounded_report"),
        ("Query project memory and documents to produce an audit brief", "rag_grounded_report"),
        ("Search indexed engineering specs and generate a cited status report", "rag_grounded_report"),
        ("Read the uploaded contract PDF and produce a risk summary report", "rag_grounded_report"),
        ("Retrieve stored architecture notes and export a project report", "rag_grounded_report"),
        ("Ground answers in uploaded CSV data and generate an analytics report", "rag_grounded_report"),
        ("Analyze the feasibility of launching a low-cost AI healthcare appointment platform for small clinics with risks, privacy, and roadmap", "full_awse_pipeline"),
        ("Architect an enterprise offline-first multi-agent platform with security audit, benchmarks, and executive report", "full_awse_pipeline"),
        ("Design a complete B2B SaaS migration strategy with architecture, cost model, risks, and implementation plan", "full_awse_pipeline"),
        ("Evaluate deploying a rural telemedicine network with regulatory, technical, and financial recommendations", "full_awse_pipeline"),
        ("Develop a comprehensive zero-trust modernization plan with threat model, rollout phases, and executive report", "full_awse_pipeline"),
        ("Assess launching a fintech fraud detection platform with compliance, architecture, risks, and strategy", "full_awse_pipeline"),
        ("Plan a multi-region hospital scheduling system with privacy compliance, cost analysis, and roadmap", "full_awse_pipeline"),
        ("Design an end-to-end local AI platform with training pipeline, evaluation, security controls, and deployment plan", "full_awse_pipeline"),
    ]
    data = _dedupe(raw)
    info = DatasetInfo(
        name="nexus_workflow_planning_v1",
        source="NEXUS Workflow Template Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Validated workflow pattern labels mapped to deterministic DAG templates",
        limitations="Predicts structural pattern; deterministic DAG builder enforces cycle-free execution",
        examples_count=len(data),
    )
    return data, info


def get_retrieval_dataset() -> tuple[list[tuple[str, str, int]], DatasetInfo]:
    """(query, passage, relevant_label 1/0)"""
    raw: list[tuple[str, str, int]] = [
        ("PostgreSQL port conflict Docker", "Native Windows PostgreSQL occupies port 5432; map Docker postgres to host port 5433.", 1),
        ("PostgreSQL port conflict Docker", "Flutter uses Material 3 dark theme colors in main.dart.", 0),
        ("HIPAA clinic appointment privacy", "Clinic appointment platforms storing PHI require encryption at rest, audit logs, and RBAC.", 1),
        ("HIPAA clinic appointment privacy", "React components should avoid unnecessary state updates inside useEffect.", 0),
        ("Q4_K_M quantization RAM usage", "Q4_K_M 1.5B GGUF models require approximately 1.6 GB RAM on CPU.", 1),
        ("Q4_K_M quantization RAM usage", "SMTP_PORT 587 is used for STARTTLS email delivery.", 0),
        ("JWT token expiration refresh", "Access tokens expire in 15 minutes and rotate via HTTP-only refresh cookies.", 1),
        ("JWT token expiration refresh", "Qdrant collections store dense 384-dimensional vectors.", 0),
        ("DAG cycle prevention workflow", "Topological sort detects circular dependencies before workflow execution begins.", 1),
        ("DAG cycle prevention workflow", "CSS grid layouts adapt from 3 columns to 1 column at 360px width.", 0),
        ("Local TF-IDF BM25 reranking", "BM25 scores passages by term frequency saturation and inverse document frequency.", 1),
        ("Local TF-IDF BM25 reranking", "Docker Compose mounts persistent volumes for redis_data.", 0),
        ("Redis distributed rate limiting", "Redis INCR with EXPIRE enforces sliding-window rate limits across replicas.", 1),
        ("Redis distributed rate limiting", "PDF export generates binary %PDF- documents via reportlab.", 0),
        ("Android emulator backend URL", "Android emulators reach host services at 10.0.2.2 rather than localhost.", 1),
        ("Android emulator backend URL", "PyJWT decodes HS256 bearer tokens in FastAPI dependencies.", 0),
        ("Calibrated logistic regression", "CalibratedClassifierCV maps decision margins to well-calibrated probabilities.", 1),
        ("Calibrated logistic regression", "PostgreSQL foreign key constraints prevent orphan report records.", 0),
        ("Offline RAG document chunking", "Documents are cleaned and split into overlapping 500-token chunks for indexing.", 1),
        ("Offline RAG document chunking", "Nginx proxies port 80 traffic to upstream web and gateway services.", 0),
    ]
    info = DatasetInfo(
        name="nexus_retrieval_relevance_v1",
        source="NEXUS Retrieval Pairwise Relevance Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Query-passage pairs with binary relevance labels across NEXUS topics",
        limitations="Compact pairwise corpus; supplement with user relevance feedback",
        examples_count=len(raw),
    )
    return raw, info


def get_quality_dataset() -> tuple[list[tuple[str, str, int, str]], DatasetInfo]:
    """(query, output_text, evidence_count, label: pass | needs_revision | incomplete)"""
    raw: list[tuple[str, str, int, str]] = [
        ("Analyze clinic risks and roadmap", "Architecture: FastAPI + PostgreSQL. Risks: HIPAA PHI exposure mitigated via encryption and RBAC [1]. Roadmap: Phase 1 MVP, Phase 2 Pilot [2].", 2, "pass"),
        ("Compare PostgreSQL and Qdrant", "PostgreSQL handles ACID relational queries and RBAC [1]. Qdrant handles vector similarity search [2]. Recommendation: Use both together.", 2, "pass"),
        ("Summarize Q3 audit findings", "1. Auth middleware enforces RBAC [1]. 2. Redis rate limiting is active [1]. 3. No critical leaks found.", 1, "pass"),
        ("Explain DAG validation", "A DAG prevents cycles by checking in-degree counts via Kahn's topological sort algorithm [1].", 1, "pass"),
        ("Analyze clinic risks and roadmap", "The platform will cost $1000 and guarantees 100% accuracy without any risks.", 0, "needs_revision"),
        ("Compare PostgreSQL and Qdrant", "PostgreSQL is always faster than everything and Qdrant is never needed, although Qdrant is required.", 0, "needs_revision"),
        ("Summarize Q3 audit findings", "Everything is probably fine, maybe some issues exist, not sure about the details.", 0, "needs_revision"),
        ("Generate a security report", "All systems are 100% unhackable and certified compliant with all global laws.", 0, "needs_revision"),
        ("Analyze clinic risks and roadmap", "TODO", 0, "incomplete"),
        ("Compare PostgreSQL and Qdrant", "PostgreSQL.", 0, "incomplete"),
        ("Summarize Q3 audit findings", "No data.", 0, "incomplete"),
        ("Generate a security report", "Error: pending.", 0, "incomplete"),
    ]
    info = DatasetInfo(
        name="nexus_output_quality_v1",
        source="NEXUS Output Quality Evaluation Corpus",
        license="MIT (NEXUS Project)",
        collection_method="Annotated outputs across pass, needs_revision, and incomplete tiers",
        limitations="Evaluates structural/evidence signals; does not verify external factual truth",
        examples_count=len(raw),
    )
    return raw, info
