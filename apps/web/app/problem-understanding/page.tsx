"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ModuleLayout from "@/components/layout/ModuleLayout";
import {
  cancelAwseExecution,
  createOrchestrationPlan,
  executeAgentCouncil,
  generateSolutionReport,
  getAwseExecutionDetail,
  listAwseExecutions,
  retryAwseExecution,
  type AwseExecutionSummary,
  type OrchestrationResponse,
  type SolutionReport,
} from "@/services/orchestration.service";
import { RetrievalResult, searchIndexedKnowledge } from "@/services/rag.service";

const SAMPLE_PROBLEMS = [
  {
    label: "Healthcare Clinics (Sample Demo)",
    text: "Analyze the feasibility of launching a low-cost AI-powered healthcare appointment platform for small clinics. Identify the required architecture, technology stack, risks, privacy requirements, estimated development roadmap and recommended implementation strategy.",
  },
  {
    label: "Smart Irrigation (IoT)",
    text: "I want to develop a low-cost smart irrigation system for small farmers operating under intermittent 2G rural connectivity.",
  },
  {
    label: "Code Security Refactor",
    text: "Refactor our Python FastAPI webhook handler to enforce HMAC SHA-256 verification, add pytest tests, and review security flaws.",
  },
  {
    label: "KPI Anomaly & SQL",
    text: "Analyze our weekly active signup series [120, 118, 125, 490, 122, 119], detect anomalies, and write a PostgreSQL retention query.",
  },
  {
    label: "Knowledge Summary",
    text: "Summarize our authentication token rotation policy into five concise bullet points under 120 words.",
  },
];

type FailedAction = "plan" | "execute" | "report" | "knowledge" | "retry" | null;

function nodeStatusBadge(status: string): string {
  switch (status.toLowerCase()) {
    case "completed":
    case "passed":
    case "pass":
    case "approved":
      return "border-emerald-500/30 bg-emerald-500/15 text-emerald-300";
    case "running":
    case "retrying":
      return "border-cyan-500/30 bg-cyan-500/15 text-cyan-300";
    case "failed":
    case "fail":
    case "rejected":
      return "border-rose-500/30 bg-rose-500/15 text-rose-300";
    case "cancelled":
    case "skipped":
    case "needs_revision":
    case "warn":
      return "border-amber-500/30 bg-amber-500/15 text-amber-300";
    default:
      return "border-white/15 bg-white/[0.06] text-dark-300";
  }
}

export default function ProblemUnderstandingPage() {
  const router = useRouter();
  const [problem, setProblem] = useState(SAMPLE_PROBLEMS[0].text);
  const [context, setContext] = useState("");
  const [executionMode, setExecutionMode] = useState<"auto" | "parallel" | "sequential">("auto");
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<string, string>>({});

  const [result, setResult] = useState<OrchestrationResponse | null>(null);
  const [report, setReport] = useState<SolutionReport | null>(null);
  const [history, setHistory] = useState<AwseExecutionSummary[]>([]);
  const [retrieval, setRetrieval] = useState<RetrievalResult[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [searchingKnowledge, setSearchingKnowledge] = useState(false);
  const [controlling, setControlling] = useState(false);
  const [error, setError] = useState("");
  const [failedAction, setFailedAction] = useState<FailedAction>(null);

  const trimmedLength = problem.trim().length;
  const isValidProblem = trimmedLength >= 10 && trimmedLength <= 4000;

  const loadHistory = useCallback(async () => {
    try {
      const rows = await listAwseExecutions(12);
      setHistory(Array.isArray(rows) ? rows : []);
    } catch {
      // ignore initial history load error when core-api is unavailable
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  function applyResult(res: OrchestrationResponse) {
    setResult(res);
    setReport(res.report ?? null);
    void loadHistory();
  }

  async function runPlan() {
    if (!isValidProblem || loading) {
      if (!isValidProblem) {
        setError("Please enter at least 10 characters describing your problem.");
      }
      return;
    }
    setLoading(true);
    setError("");
    setFailedAction(null);
    try {
      const cleanedClarifications = Object.fromEntries(
        Object.entries(clarificationAnswers).filter(([, v]) => v.trim().length > 0),
      );
      const res = await createOrchestrationPlan({
        problem: problem.trim(),
        context: context.trim() || undefined,
        clarifications: Object.keys(cleanedClarifications).length ? cleanedClarifications : undefined,
        execution_mode: executionMode,
      });
      setRetrieval([]);
      applyResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to synthesize workflow plan.");
      setFailedAction("plan");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPlan();
  }

  async function handleExecute() {
    if (!isValidProblem || executing) return;
    setExecuting(true);
    setError("");
    setFailedAction(null);
    try {
      const cleanedClarifications = Object.fromEntries(
        Object.entries(clarificationAnswers).filter(([, v]) => v.trim().length > 0),
      );
      const res = await executeAgentCouncil({
        problem: (result?.problem ?? problem).trim(),
        context: context.trim() || undefined,
        clarifications: Object.keys(cleanedClarifications).length ? cleanedClarifications : undefined,
        execution_mode: executionMode,
        max_qc_revisions: 1,
      });
      applyResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Execution failed.");
      setFailedAction("execute");
    } finally {
      setExecuting(false);
    }
  }

  async function handleReport() {
    if (!result || generatingReport) return;
    setGeneratingReport(true);
    setError("");
    setFailedAction(null);
    try {
      const rep = await generateSolutionReport({
        problem: result.problem,
        context: context.trim() || undefined,
        request_id: result.execution.execution_id,
      });
      setReport(rep);
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Report generation failed.");
      setFailedAction("report");
    } finally {
      setGeneratingReport(false);
    }
  }

  async function handleCancelExecution() {
    if (!result || controlling) return;
    setControlling(true);
    setError("");
    try {
      applyResult(await cancelAwseExecution(result.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cancel failed.");
    } finally {
      setControlling(false);
    }
  }

  async function handleRecoverExecution() {
    if (!result || controlling) return;
    setControlling(true);
    setError("");
    setFailedAction(null);
    try {
      applyResult(await retryAwseExecution(result.execution.execution_id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failure recovery failed.");
      setFailedAction("retry");
    } finally {
      setControlling(false);
    }
  }

  async function handleLoadExecution(executionId: string) {
    setLoading(true);
    setError("");
    try {
      const detail = await getAwseExecutionDetail(executionId);
      setProblem(detail.problem);
      applyResult(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load execution record.");
    } finally {
      setLoading(false);
    }
  }

  async function handleKnowledgeSearch() {
    if (!result || searchingKnowledge) return;
    setSearchingKnowledge(true);
    setError("");
    setFailedAction(null);
    try {
      setRetrieval(await searchIndexedKnowledge(result.problem));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Knowledge search failed.");
      setFailedAction("knowledge");
    } finally {
      setSearchingKnowledge(false);
    }
  }

  function handleRetryError() {
    if (failedAction === "execute") void handleExecute();
    else if (failedAction === "report") void handleReport();
    else if (failedAction === "knowledge") void handleKnowledgeSearch();
    else if (failedAction === "retry") void handleRecoverExecution();
    else void runPlan();
  }

  function handleCreateProject() {
    if (!report) return;
    window.localStorage.setItem("nexus_solution_report", JSON.stringify(report));
    router.push("/projects/create?source=orchestration");
  }

  function handleExportReport() {
    if (!report) return;
    const costLines = report.cost_assessment
      ? [
          `Estimate: ${report.cost_assessment.estimate}`,
          `Data Source: ${report.cost_assessment.data_source}`,
          `Uncertainty: ${report.cost_assessment.uncertainty}`,
          ...report.cost_assessment.assumptions.map((a) => `- Assumption: ${a}`),
        ]
      : [report.cost_estimate];

    const markdown = [
      `# ${report.title}`,
      "",
      report.summary,
      "",
      "## Recommendation",
      report.recommendation,
      "",
      "## Implementation Steps",
      ...report.implementation_steps.map((step, idx) => `${idx + 1}. ${step}`),
      "",
      "## Cost Assessment",
      ...costLines,
      "",
      "## Risks",
      ...report.risks.map((risk) => `- ${risk}`),
    ].join("\n");

    const download = document.createElement("a");
    download.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    download.download = `${report.request_id}-awse-report.md`;
    download.click();
    URL.revokeObjectURL(download.href);
  }

  const stages = result?.explainability?.parallel_stages?.length
    ? result.explainability.parallel_stages
    : result?.workflow.map((n) => [n.id]) ?? [];

  const nodesById = new Map((result?.workflow ?? []).map((n) => [n.id, n]));

  return (
    <ModuleLayout
      title="Adaptive Workflow Synthesis Engine (AWSE)"
      subtitle="Analyze objective & constraints, synthesize a task-specific DAG, and execute real specialized agents."
      badge="AWSE Core"
      subnav={[
        { label: "AWSE Synthesis", href: "/problem-understanding" },
        { label: "Local Intelligence", href: "/intelligence-center" },
        { label: "Agent Bus", href: "/intelligence-center/communication" },
        { label: "Workflows Hub", href: "/workflows" },
        { label: "Run History", href: "/workflows/history" },
        { label: "AI Chat", href: "/chat" },
      ]}
    >
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)]">
        {/* Left column: Submission + History */}
        <div className="min-w-0 space-y-5">
          <form
            onSubmit={handleSubmit}
            className="min-w-0 space-y-4 rounded-2xl border border-white/[0.08] bg-dark-900/60 p-4 sm:p-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <label htmlFor="problem" className="text-sm font-semibold text-white">
                  Problem or Objective
                </label>
                <p className="mt-1 text-xs text-dark-400">
                  AWSE extracts constraints, selects live agents/tools, builds a sequential/parallel DAG, and runs validation.
                </p>
              </div>
              <span className="shrink-0 text-[11px] font-mono text-dark-400">{trimmedLength}/4000</span>
            </div>

            <div className="flex flex-wrap gap-2">
              {SAMPLE_PROBLEMS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => setProblem(sample.text)}
                  className="min-h-[34px] rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-dark-200 transition hover:border-brand-500/40 hover:text-white"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <textarea
              id="problem"
              value={problem}
              onChange={(e) => setProblem(e.target.value)}
              rows={5}
              className="w-full min-w-0 resize-y rounded-xl border border-white/10 bg-dark-950 px-3.5 py-3 text-sm leading-6 text-white outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/20"
              placeholder="Describe the goal, constraints, metrics, or code problem (minimum 10 characters)..."
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="context" className="mb-1 block text-xs font-medium text-dark-300">
                  Optional Context / Constraints
                </label>
                <input
                  id="context"
                  type="text"
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  placeholder="Budget cap, region, tech stack..."
                  className="w-full rounded-xl border border-white/10 bg-dark-950 px-3 py-2 text-xs text-white outline-none focus:border-brand-500/60"
                />
              </div>
              <div>
                <label htmlFor="execMode" className="mb-1 block text-xs font-medium text-dark-300">
                  DAG Execution Mode
                </label>
                <select
                  id="execMode"
                  value={executionMode}
                  onChange={(e) => setExecutionMode(e.target.value as "auto" | "parallel" | "sequential")}
                  className="w-full rounded-xl border border-white/10 bg-dark-950 px-3 py-2 text-xs text-white outline-none focus:border-brand-500/60"
                >
                  <option value="auto">Adaptive (Parallel + Sequential)</option>
                  <option value="parallel">Maximize Parallel Stages</option>
                  <option value="sequential">Strict Sequential</option>
                </select>
              </div>
            </div>

            {result?.understanding?.clarification_needed && result.understanding.clarification_questions.length > 0 && (
              <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3.5">
                <p className="text-xs font-semibold text-amber-300">
                  Missing Information Detected — Optional Clarifications Improve Confidence
                </p>
                {result.understanding.clarification_questions.map((q) => (
                  <div key={q} className="space-y-1">
                    <label className="block text-[11px] text-dark-200">{q}</label>
                    <input
                      type="text"
                      value={clarificationAnswers[q] ?? ""}
                      onChange={(e) =>
                        setClarificationAnswers((prev) => ({ ...prev, [q]: e.target.value }))
                      }
                      placeholder="Provide clarification..."
                      className="w-full rounded-lg border border-white/10 bg-dark-950 px-3 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                    />
                  </div>
                ))}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-300"
              >
                <span className="min-w-0 flex-1 break-words">{error}</span>
                <button
                  type="button"
                  onClick={handleRetryError}
                  className="min-h-[34px] shrink-0 rounded-lg border border-red-400/30 bg-red-500/20 px-3 py-1.5 font-semibold text-red-200 hover:bg-red-500/30"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="submit"
                disabled={loading || executing || !isValidProblem}
                className="min-h-[42px] flex-1 rounded-xl border border-brand-500/40 bg-brand-600/20 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white transition hover:bg-brand-600/40 disabled:opacity-50"
              >
                {loading ? "Synthesizing DAG..." : "1. Plan Adaptive Workflow"}
              </button>
              <button
                type="button"
                disabled={loading || executing || !isValidProblem}
                onClick={handleExecute}
                className="min-h-[42px] flex-1 rounded-xl bg-brand-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white transition hover:bg-brand-500 disabled:opacity-50"
              >
                {executing ? "Executing Agents..." : "2. Execute Real Workflow"}
              </button>
            </div>
          </form>

          {/* Persisted Execution History */}
          <section className="rounded-2xl border border-white/[0.08] bg-dark-900/60 p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                Recent Persisted Executions ({history.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadHistory()}
                className="text-xs text-brand-300 hover:underline"
              >
                Refresh
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-dark-400">No AWSE executions saved yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {history.map((item) => (
                  <button
                    key={item.execution_id}
                    type="button"
                    onClick={() => void handleLoadExecution(item.execution_id)}
                    className="w-full text-left rounded-xl border border-white/[0.06] bg-white/[0.02] hover:border-brand-500/40 p-3 transition space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-brand-300">{item.execution_id}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border ${nodeStatusBadge(item.status)}`}>
                        {item.status} • {item.confidence}%
                      </span>
                    </div>
                    <p className="text-xs text-white line-clamp-1">{item.problem}</p>
                    <p className="text-[11px] text-dark-400">
                      {item.domain} ({item.complexity}) • {item.completed_nodes}/{item.total_nodes} nodes
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Full AWSE Visibility */}
        <section className="min-w-0 space-y-5 rounded-2xl border border-white/[0.08] bg-dark-900/60 p-4 sm:p-6">
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-5 w-1/2 rounded bg-white/10" />
              <div className="h-24 rounded-xl bg-white/[0.05]" />
              <div className="h-44 rounded-xl bg-white/[0.05]" />
            </div>
          ) : !result ? (
            <div className="flex min-h-72 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-dark-400">
              <p className="font-medium text-dark-200">Submit a problem to inspect AWSE synthesis</p>
              <p className="max-w-md text-xs">
                Inspect objective analysis, domain classification, selected agents &amp; reasons, parallel/sequential DAG stages, execution telemetry, and evidence-grounded reports.
              </p>
            </div>
          ) : (
            <>
              {/* Interpretation Header */}
              <div className="space-y-2 border-b border-white/[0.08] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-brand-400">
                    {result.domain.replace(/_/g, " ")}
                  </span>
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-full border ${nodeStatusBadge(result.execution.status)}`}>
                    {result.execution.status}
                  </span>
                </div>
                <h2 className="break-words text-lg font-bold text-white">
                  {result.understanding?.objective || result.intent}
                </h2>
                <div className="flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded-full border border-brand-500/30 bg-brand-500/10 px-2.5 py-1 text-brand-300">
                    Complexity: {result.complexity}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-dark-200">
                    Confidence: {result.confidence}% ({result.explainability?.confidence_basis?.level ?? "assessed"})
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-dark-200">
                    Validation: {result.validation_status}
                  </span>
                </div>

                {result.understanding && (
                  <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2 text-xs">
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <p className="font-semibold text-dark-300 mb-1">Extracted Constraints</p>
                      <ul className="space-y-0.5 text-dark-400">
                        {result.understanding.constraints.map((c) => (
                          <li key={c}>• {c}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                      <p className="font-semibold text-dark-300 mb-1">Expected Outcomes</p>
                      <ul className="space-y-0.5 text-dark-400">
                        {result.understanding.expected_outcomes.map((o) => (
                          <li key={o}>• {o}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              {/* Retrieval Decisions & Selected Tools */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                  Retrieval &amp; Tooling Decisions
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                  {[
                    ["RAG", result.rag_required ? "Required" : "Not needed"],
                    ["Memory", result.memory_required ? "Required" : "Not needed"],
                    ["Ext. Search", result.external_search_required ? "Selected" : "Skipped"],
                    ["Validation", result.validation_required ? "Required" : "Skipped"],
                  ].map(([label, val]) => (
                    <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
                      <p className="text-[10px] uppercase text-dark-500">{label}</p>
                      <p className="mt-0.5 font-semibold text-white">{val}</p>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {result.selected_tools.map((tool) => (
                    <span key={tool} className="rounded-md bg-cyan-500/10 px-2 py-0.5 text-[11px] font-mono text-cyan-300">
                      {tool}
                    </span>
                  ))}
                </div>
              </div>

              {/* Selected Agents + Reasons */}
              {result.selected_agents && result.selected_agents.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                    Selected Agents &amp; Rationale ({result.selected_agents.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {result.selected_agents.map((a) => (
                      <div key={a.agent_type} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{a.name}</span>
                          <span className="font-mono text-[10px] text-brand-300">{a.model}</span>
                        </div>
                        <p className="text-dark-400">{a.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Stage-by-Stage Workflow DAG Timeline (Responsive Vertical on Mobile) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                    Synthesized Workflow DAG ({stages.length} stages, {result.workflow.length} nodes)
                  </h3>
                  <div className="flex items-center gap-2">
                    {result.execution.status === "running" && (
                      <button
                        type="button"
                        disabled={controlling}
                        onClick={handleCancelExecution}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                      >
                        Cancel
                      </button>
                    )}
                    {result.execution.failed_nodes.length > 0 && (
                      <button
                        type="button"
                        disabled={controlling}
                        onClick={handleRecoverExecution}
                        className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-200"
                      >
                        {controlling ? "Retrying..." : "Recover Failed Nodes"}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  {stages.map((stageNodeIds, sIdx) => {
                    const isParallel = stageNodeIds.length > 1;
                    return (
                      <div key={`stage-${sIdx}`} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-dark-300">Stage {sIdx + 1}</span>
                          <span className="font-mono text-cyan-300">
                            {isParallel ? `Parallel (${stageNodeIds.length} nodes)` : "Sequential"}
                          </span>
                        </div>
                        <div className={`grid gap-2.5 ${isParallel ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
                          {stageNodeIds.map((nid) => {
                            const node = nodesById.get(nid);
                            if (!node) return null;
                            const isOpen = Boolean(expandedNodes[node.id]);
                            return (
                              <div key={node.id} className="rounded-xl border border-white/[0.08] bg-dark-950/70 p-3 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-white truncate">{node.name}</p>
                                    <p className="text-[10px] font-mono text-dark-400">
                                      {node.id} {node.depends_on.length > 0 ? `← ${node.depends_on.join(", ")}` : "(root)"}
                                    </p>
                                  </div>
                                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${nodeStatusBadge(node.status)}`}>
                                    {node.status}
                                  </span>
                                </div>
                                {(node.duration_ms ?? 0) > 0 && (
                                  <p className="text-[10px] font-mono text-dark-400">
                                    {Math.round(node.duration_ms ?? 0)} ms • {node.tokens_used ?? 0} tok • attempts: {node.attempts ?? 0}
                                  </p>
                                )}
                                {node.error && <p className="text-[11px] text-rose-300 break-words">{node.error}</p>}
                                {node.output && (
                                  <div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedNodes((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
                                      }
                                      className="text-[11px] text-brand-300 hover:underline"
                                    >
                                      {isOpen ? "Hide output" : "Inspect output"}
                                    </button>
                                    {isOpen && (
                                      <pre className="mt-1.5 whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2 text-[11px] text-dark-200 max-h-48 overflow-y-auto">
                                        {node.output}
                                      </pre>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quality Control Layer: Validator, Critic & Recommendation Decision Matrix */}
              {result.quality_control && (
                <div className="space-y-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold uppercase tracking-wider text-dark-300">
                      Quality Control &amp; Decision Matrix
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      {result.quality_control.revision_attempts > 0 && (
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-cyan-300">
                          Revisions: {result.quality_control.revision_attempts}/{result.quality_control.max_revision_attempts}
                        </span>
                      )}
                      {result.quality_control.loop_prevented && (
                        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-amber-300">
                          Bounded Revision Cap Reached
                        </span>
                      )}
                    </div>
                  </div>

                  {result.quality_control.warnings.length > 0 && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3 space-y-1">
                      <p className="font-semibold text-amber-300">
                        Detected Quality Warnings ({result.quality_control.warnings.length})
                      </p>
                      <ul className="space-y-0.5 text-amber-100/90">
                        {result.quality_control.warnings.map((w, i) => (
                          <li key={`qc-warn-${i}`} className="break-words">• {w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                    {result.quality_control.validation && (
                      <details open className="rounded-xl border border-white/[0.06] bg-dark-950/60 p-3 space-y-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-white">
                          <span>Validator Checks ({result.quality_control.validation.score}/100)</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border ${nodeStatusBadge(result.quality_control.validation.verdict)}`}>
                            {result.quality_control.validation.verdict}
                          </span>
                        </summary>
                        {result.quality_control.validation.evaluation_method && (
                          <p className="text-[11px] text-dark-400 break-words">
                            Method: {result.quality_control.validation.evaluation_method}
                          </p>
                        )}
                        {result.quality_control.validation.checks.length > 0 && (
                          <div className="space-y-1">
                            {result.quality_control.validation.checks.map((chk, idx) => (
                              <div key={`${chk.name}-${idx}`} className="rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono text-[11px] text-dark-200">{chk.name}</span>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded border ${nodeStatusBadge(chk.status)}`}>
                                    {chk.status}
                                  </span>
                                </div>
                                {chk.details && <p className="mt-0.5 text-[11px] text-dark-400 break-words">{chk.details}</p>}
                              </div>
                            ))}
                          </div>
                        )}
                        {[
                          ["Schema Errors", result.quality_control.validation.schema_errors],
                          ["Missing Sections", result.quality_control.validation.missing_sections],
                          ["Citation Issues", result.quality_control.validation.citation_issues],
                          ["Numerical Issues", result.quality_control.validation.numerical_issues],
                          ["Missing/Failed Agents", result.quality_control.validation.missing_or_failed_agents],
                        ].map(([label, items]) => {
                          const list = items as string[];
                          if (!list || list.length === 0) return null;
                          return (
                            <div key={String(label)} className="pt-1">
                              <p className="text-[11px] font-semibold text-rose-300">{String(label)}:</p>
                              <ul className="space-y-0.5 text-[11px] text-rose-200/90">
                                {list.map((entry, idx) => (
                                  <li key={`${String(label)}-${idx}`} className="break-words">• {entry}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </details>
                    )}

                    {result.quality_control.critic && (
                      <details open className="rounded-xl border border-white/[0.06] bg-dark-950/60 p-3 space-y-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-semibold text-white">
                          <span>Critic Audit ({result.quality_control.critic.overall_score.toFixed(1)}/10)</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border ${nodeStatusBadge(result.quality_control.critic.verdict)}`}>
                            {result.quality_control.critic.verdict}
                          </span>
                        </summary>
                        {result.quality_control.critic.evaluation_method && (
                          <p className="text-[11px] text-dark-400 break-words">
                            Rubric: {result.quality_control.critic.evaluation_method}
                          </p>
                        )}
                        {Object.keys(result.quality_control.critic.scores).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(result.quality_control.critic.scores).map(([dim, val]) => (
                              <span key={dim} className="rounded-md bg-white/[0.04] px-2 py-0.5 text-[10px] text-dark-200">
                                {dim}: {val}/10
                              </span>
                            ))}
                          </div>
                        )}
                        {[
                          ["Contradictions", result.quality_control.critic.contradictions],
                          ["Unsupported Claims", result.quality_control.critic.unsupported_claims],
                          ["Missing Requirements", result.quality_control.critic.missing_requirements],
                          ["Weak Evidence", result.quality_control.critic.weak_evidence],
                          ["Flagged Assumptions", result.quality_control.critic.flagged_assumptions],
                          ["Incomplete Outputs", result.quality_control.critic.incomplete_outputs],
                        ].map(([label, items]) => {
                          const list = items as string[];
                          if (!list || list.length === 0) return null;
                          return (
                            <div key={String(label)} className="pt-1">
                              <p className="text-[11px] font-semibold text-amber-300">{String(label)}:</p>
                              <ul className="space-y-0.5 text-[11px] text-dark-300">
                                {list.map((entry, idx) => (
                                  <li key={`${String(label)}-${idx}`} className="break-words">• {entry}</li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </details>
                    )}
                  </div>

                  {result.quality_control.recommendation && (
                    <div className="rounded-xl border border-white/[0.06] bg-dark-950/60 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          Alternatives Comparison &amp; Recommendation
                        </span>
                        {result.quality_control.recommendation.uncertainty?.level && (
                          <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-300">
                            Uncertainty: {result.quality_control.recommendation.uncertainty.level}
                          </span>
                        )}
                      </div>
                      {result.quality_control.recommendation.recommended_option && (
                        <p className="text-emerald-300 font-medium break-words">
                          Recommended: {result.quality_control.recommendation.recommended_option}
                        </p>
                      )}
                      {result.quality_control.recommendation.rationale && (
                        <p className="text-dark-300 break-words">{result.quality_control.recommendation.rationale}</p>
                      )}
                      {result.quality_control.recommendation.alternatives.length > 0 && (
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {result.quality_control.recommendation.alternatives.map((alt, idx) => (
                            <div key={`${alt.name}-${idx}`} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5 space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white break-words">{alt.name}</span>
                                {alt.score !== undefined && (
                                  <span className="font-mono text-[10px] text-brand-300">
                                    {(Number(alt.score) * 100).toFixed(0)}/100
                                  </span>
                                )}
                              </div>
                              {alt.pros && alt.pros.length > 0 && (
                                <p className="text-[11px] text-emerald-300/90 break-words">+ {alt.pros.join("; ")}</p>
                              )}
                              {alt.cons && alt.cons.length > 0 && (
                                <p className="text-[11px] text-amber-300/90 break-words">- {alt.cons.join("; ")}</p>
                              )}
                              {alt.risks && alt.risks.length > 0 && (
                                <p className="text-[11px] text-rose-300/90 break-words">Risk: {alt.risks.join("; ")}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {result.quality_control.recommendation.trade_offs.length > 0 && (
                        <div>
                          <p className="text-[11px] font-semibold text-dark-300">Trade-offs:</p>
                          <ul className="space-y-0.5 text-[11px] text-dark-400">
                            {result.quality_control.recommendation.trade_offs.map((t, i) => (
                              <li key={`to-${i}`} className="break-words">• {t}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Confidence Basis & Explainability */}
              {result.explainability && (
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 space-y-2 text-xs">
                  <h3 className="font-semibold uppercase tracking-wider text-dark-400">
                    Explainability &amp; Confidence Basis ({result.confidence}%)
                  </h3>
                  <p className="text-dark-200">{result.explainability.workflow_summary}</p>
                  <ul className="space-y-0.5 text-dark-400">
                    {result.explainability.confidence_basis.basis.map((b) => (
                      <li key={b}>• {b}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Evidence & RAG Search */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                    Evidence &amp; Sources ({result.evidence.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleKnowledgeSearch}
                    disabled={searchingKnowledge}
                    className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-cyan-300 disabled:opacity-50"
                  >
                    {searchingKnowledge ? "Searching..." : "Query Knowledge Base"}
                  </button>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {result.evidence.map((ev, i) => (
                    <div key={`${ev.title}-${i}`} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{ev.title}</span>
                        <span className="font-mono text-[10px] text-brand-300">{ev.source}</span>
                      </div>
                      <p className="mt-0.5 text-dark-400 break-words">{ev.relevance}</p>
                    </div>
                  ))}
                </div>
                {retrieval.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {retrieval.map((item) => (
                      <div key={item.chunk_id} className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.04] p-2.5 text-xs">
                        <span className="font-semibold text-white">{item.source}</span>
                        <span className="ml-2 text-[10px] text-cyan-300">{Math.round(item.relevance * 100)}% match</span>
                        <p className="mt-1 text-dark-300">{item.text}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={handleExecute}
                  disabled={executing}
                  className="min-h-[42px] flex-1 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-brand-300 hover:bg-brand-500/20 disabled:opacity-50"
                >
                  {executing ? "Running Agents..." : "Re-run Full Workflow"}
                </button>
                <button
                  type="button"
                  onClick={handleReport}
                  disabled={generatingReport}
                  className="min-h-[42px] flex-1 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {generatingReport ? "Generating Report..." : "View / Refresh Solution Report"}
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Final Solution Report & Transparent Cost Assessment */}
      {report && (
        <section className="mt-6 space-y-5 rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                Synthesized Solution Report
              </p>
              <h2 className="mt-1 break-words text-xl font-bold text-white">{report.title}</h2>
              <p className="mt-1 break-words text-sm text-dark-300">{report.summary}</p>
            </div>
            <span className={`text-xs px-2.5 py-1 rounded-full border ${nodeStatusBadge(report.validation_status ?? "passed")}`}>
              Validation: {report.validation_status ?? "passed"}
            </span>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
              Final Recommendation
            </h3>
            <pre className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-white font-sans">
              {report.recommendation}
            </pre>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                Implementation Steps
              </h3>
              <ol className="mt-2 space-y-2 text-sm text-dark-200">
                {report.implementation_steps.map((step, index) => (
                  <li key={`${index}-${step}`} className="break-words">
                    <span className="mr-2 font-semibold text-emerald-400">{index + 1}.</span>
                    {step}
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-white/[0.08] bg-dark-950/60 p-3.5 space-y-1.5 text-xs">
                <h3 className="font-semibold uppercase tracking-wider text-dark-400">
                  Cost Assessment (Source &amp; Uncertainty)
                </h3>
                <p className="text-sm font-semibold text-white">
                  {report.cost_assessment?.estimate || report.cost_estimate}
                </p>
                {report.cost_assessment && (
                  <>
                    <p className="text-dark-300">
                      <strong>Data Source:</strong> {report.cost_assessment.data_source}
                    </p>
                    <p className="text-amber-300/90">
                      <strong>Uncertainty:</strong> {report.cost_assessment.uncertainty}
                    </p>
                    {report.cost_assessment.assumptions.length > 0 && (
                      <ul className="text-dark-400 space-y-0.5 pt-1">
                        {report.cost_assessment.assumptions.map((a) => (
                          <li key={a}>• Assumption: {a}</li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                  Identified Risks &amp; Validation Notes
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-dark-300">
                  {report.risks.map((risk) => (
                    <li key={risk} className="break-words">• {risk}</li>
                  ))}
                </ul>
              </div>
              {report.trade_offs && report.trade_offs.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">
                    Key Trade-offs &amp; Uncertainty ({report.uncertainty?.level ?? "assessed"})
                  </h3>
                  <ul className="mt-2 space-y-1 text-xs text-dark-300">
                    {report.trade_offs.map((t, idx) => (
                      <li key={`rep-to-${idx}`} className="break-words">• {t}</li>
                    ))}
                    {report.uncertainty?.reasons?.map((u, idx) => (
                      <li key={`rep-unc-${idx}`} className="break-words text-amber-300/90">• Uncertainty: {u}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={handleCreateProject}
              className="min-h-[42px] rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-500"
            >
              Create Project from Report
            </button>
            <button
              type="button"
              onClick={handleExportReport}
              className="min-h-[42px] rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-dark-200 transition hover:bg-white/[0.08] hover:text-white"
            >
              Export Markdown
            </button>
          </div>
        </section>
      )}
    </ModuleLayout>
  );
}
