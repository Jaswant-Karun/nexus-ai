"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import ModuleLayout from "@/components/layout/ModuleLayout";
import {
  createOrchestrationPlan,
  executeAgentCouncil,
  generateSolutionReport,
  OrchestrationResponse,
  SolutionReport,
} from "@/services/orchestration.service";
import { RetrievalResult, searchIndexedKnowledge } from "@/services/rag.service";

const SAMPLE_PROBLEMS = [
  {
    label: "Smart Irrigation",
    text: "I want to develop a low-cost smart irrigation system for small farmers.",
  },
  {
    label: "Rural Telemedicine",
    text: "Build an offline-first rural clinic triage and tele-consultation workflow for low-bandwidth regions.",
  },
  {
    label: "Microgrid Forecast",
    text: "Design a solar microgrid load-balancing and fault-alert platform for village cooperatives.",
  },
];

type FailedAction = "plan" | "execute" | "report" | "knowledge" | null;

export default function ProblemUnderstandingPage() {
  const router = useRouter();
  const [problem, setProblem] = useState(SAMPLE_PROBLEMS[0].text);
  const [result, setResult] = useState<OrchestrationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [generatingReport, setGeneratingReport] = useState(false);
  const [error, setError] = useState("");
  const [failedAction, setFailedAction] = useState<FailedAction>(null);
  const [report, setReport] = useState<SolutionReport | null>(null);
  const [retrieval, setRetrieval] = useState<RetrievalResult[]>([]);
  const [searchingKnowledge, setSearchingKnowledge] = useState(false);

  const trimmedLength = problem.trim().length;
  const isValidProblem = trimmedLength >= 10 && trimmedLength <= 4000;

  async function runPlan() {
    if (!isValidProblem || loading) {
      if (!isValidProblem) {
        setError("Please enter at least 10 characters describing your problem.");
        setFailedAction(null);
      }
      return;
    }
    setLoading(true);
    setError("");
    setFailedAction(null);
    try {
      setResult(await createOrchestrationPlan({ problem: problem.trim() }));
      setReport(null);
      setRetrieval([]);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Request failed.");
      setFailedAction("plan");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPlan();
  }

  async function handleReport() {
    if (!result || generatingReport) return;
    setGeneratingReport(true);
    setError("");
    setFailedAction(null);
    try {
      setReport(await generateSolutionReport({ problem: result.problem }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Report generation failed.");
      setFailedAction("report");
    } finally {
      setGeneratingReport(false);
    }
  }

  async function handleKnowledgeSearch() {
    if (!result || searchingKnowledge) return;
    setSearchingKnowledge(true);
    setError("");
    setFailedAction(null);
    try {
      setRetrieval(await searchIndexedKnowledge(result.problem));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Knowledge search failed.");
      setFailedAction("knowledge");
    } finally {
      setSearchingKnowledge(false);
    }
  }

  function handleCreateProject() {
    if (!report) return;
    window.localStorage.setItem("nexus_solution_report", JSON.stringify(report));
    router.push("/projects/create?source=orchestration");
  }

  function handleExportReport() {
    if (!report) return;
    const markdown = [
      `# ${report.title}`,
      "",
      report.summary,
      "",
      "## Recommendation",
      report.recommendation,
      "",
      "## Implementation Steps",
      ...report.implementation_steps.map((step, index) => `${index + 1}. ${step}`),
      "",
      "## Cost Estimate",
      report.cost_estimate,
      "",
      "## Risks",
      ...report.risks.map((risk) => `- ${risk}`),
    ].join("\n");
    const download = document.createElement("a");
    download.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    download.download = `${report.request_id}-solution-report.md`;
    download.click();
    URL.revokeObjectURL(download.href);
  }

  async function handleExecution() {
    if (!result || executing) return;
    setExecuting(true);
    setError("");
    setFailedAction(null);
    try {
      setResult(await executeAgentCouncil({ problem: result.problem }));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Execution failed.");
      setFailedAction("execute");
    } finally {
      setExecuting(false);
    }
  }

  async function handleRetry() {
    if (failedAction === "execute") await handleExecution();
    else if (failedAction === "report") await handleReport();
    else if (failedAction === "knowledge") await handleKnowledgeSearch();
    else await runPlan();
  }

  return (
    <ModuleLayout
      title="Problem Understanding"
      subtitle="Turn a real-world challenge into an explainable multi-agent plan."
      badge="Core Demo"
      subnav={[
        { label: "Problem Understanding", href: "/problem-understanding" },
        { label: "AI Chat", href: "/chat" },
        { label: "Workflow Builder", href: "/workflows" },
      ]}
    >
      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]">
        <form onSubmit={handleSubmit} className="min-w-0 space-y-4 rounded-2xl border border-white/[0.08] bg-dark-900/60 p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <label htmlFor="problem" className="text-sm font-semibold text-white">What are you trying to solve?</label>
              <p className="mt-1 text-xs text-dark-400">Describe the goal, audience, and constraints in plain language.</p>
            </div>
            <span className="shrink-0 text-[11px] font-mono text-dark-400">{trimmedLength}/4000</span>
          </div>

          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROBLEMS.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => setProblem(sample.text)}
                className="min-h-[36px] rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-dark-200 transition hover:border-brand-500/40 hover:text-white"
              >
                {sample.label}
              </button>
            ))}
          </div>

          <textarea
            id="problem"
            value={problem}
            onChange={(event) => setProblem(event.target.value)}
            rows={7}
            className="w-full min-w-0 resize-y rounded-xl border border-white/10 bg-dark-950 px-3.5 py-3 text-sm leading-6 text-white outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/20"
            placeholder="Describe the problem you want Nexus AI to investigate (minimum 10 characters)..."
          />

          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <span className="min-w-0 flex-1 break-words">{error}</span>
              <button
                type="button"
                onClick={handleRetry}
                className="min-h-[36px] shrink-0 rounded-lg border border-red-400/30 bg-red-500/20 px-3 py-1.5 font-semibold text-red-200 transition hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !isValidProblem}
            className="min-h-[44px] w-full sm:w-auto rounded-xl bg-brand-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Building orchestration plan..." : "Understand and plan"}
          </button>
        </form>

        <section className="min-w-0 space-y-4 rounded-2xl border border-white/[0.08] bg-dark-900/60 p-4 sm:p-6">
          {loading ? (
            <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Loading orchestration plan">
              <div className="h-4 w-28 rounded bg-white/10" />
              <div className="h-6 w-3/4 rounded bg-white/10" />
              <div className="grid grid-cols-2 gap-2">
                <div className="h-14 rounded-xl bg-white/[0.05]" />
                <div className="h-14 rounded-xl bg-white/[0.05]" />
              </div>
              <div className="h-28 rounded-xl bg-white/[0.05]" />
            </div>
          ) : !result ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-dark-400">
              <p className="font-medium text-dark-200">No orchestration plan yet</p>
              <p className="max-w-sm text-xs">Submit a problem on the left to inspect intent analysis, domain routing, multi-agent workflow nodes, and evidence.</p>
            </div>
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-brand-400">{result.domain}</p>
                <h2 className="mt-1 break-words text-lg font-bold text-white">{result.intent}</h2>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded-full border border-brand-500/30 bg-brand-500/10 px-2.5 py-1 text-brand-300">Complexity: {result.complexity}</span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-dark-300">Confidence: {result.confidence}%</span>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-dark-300">Validation: {result.validation_status}</span>
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">AWSE decisions</h3>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    ["RAG", result.rag_required ? "Required" : "Not required"],
                    ["Memory", result.memory_required ? "Required" : "Not required"],
                    ["External search", result.external_search_required ? "Selected" : "Skipped"],
                    ["Validation", result.validation_required ? "Required" : "Skipped"],
                  ].map(([label, value]) => <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2"><p className="text-[10px] uppercase tracking-wider text-dark-500">{label}</p><p className="mt-1 text-xs font-semibold text-white">{value}</p></div>)}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">{result.selected_tools.map((tool) => <span key={tool} className="rounded-md bg-cyan-500/10 px-2 py-1 text-[11px] text-cyan-300">{tool}</span>)}</div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Adaptive plan</h3>
                <ol className="mt-3 space-y-2">
                  {result.plan.map((step, index) => <li key={step} className="flex gap-3 text-sm text-dark-200"><span className="shrink-0 text-brand-400">0{index + 1}</span><span className="min-w-0 break-words">{step}</span></li>)}
                </ol>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Agent council</h3>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {result.agents.map((agent) => <div key={agent.name} className="min-w-0 rounded-xl border border-white/[0.06] bg-white/[0.03] p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-white">{agent.name}</p><span className="text-[10px] uppercase text-emerald-400">{agent.status}</span></div><p className="mt-1 text-xs text-dark-400">{agent.role}</p><p className="mt-2 break-words text-xs leading-5 text-dark-300">{agent.output}</p></div>)}
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Generated workflow</h3>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {result.workflow.map((node, index) => <div key={node.id} className="flex items-center gap-2"><div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2"><p className="text-xs font-semibold text-white">{node.name}</p><p className="mt-1 text-[10px] uppercase text-dark-500">{node.status}</p></div>{index < result.workflow.length - 1 && <span className="hidden sm:inline text-dark-500">→</span>}</div>)}
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Execution state</h3><span className="text-[10px] uppercase text-emerald-400">{result.execution.status}</span></div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs"><div className="min-w-0"><p className="text-dark-500">Execution</p><p className="mt-1 truncate font-mono text-dark-200">{result.execution.execution_id}</p></div><div><p className="text-dark-500">Completed nodes</p><p className="mt-1 text-white">{result.execution.completed_nodes.length} / {result.workflow.length}</p></div><div><p className="text-dark-500">Current node</p><p className="mt-1 text-white">{result.execution.current_node ?? "Finished"}</p></div></div>
                {result.execution.final_output && <p className="mt-3 break-words text-xs leading-5 text-dark-300">{result.execution.final_output}</p>}
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Workflow evidence</h3>
                <div className="mt-2 space-y-2">
                  {result.evidence.map((item, idx) => (
                    <div key={`${item.title}-${idx}`} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{item.title}</span>
                        <span className="font-mono text-[10px] text-brand-300">{item.source}</span>
                      </div>
                      <p className="mt-1 text-dark-300">{item.relevance}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Indexed knowledge</h3><button type="button" onClick={handleKnowledgeSearch} disabled={searchingKnowledge} className="min-h-[36px] rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-300 disabled:opacity-50">{searchingKnowledge ? "Searching..." : "Search knowledge"}</button></div>
                {retrieval.length > 0 ? <div className="mt-3 space-y-2">{retrieval.map((item) => <div key={item.chunk_id} className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.04] p-3"><div className="flex flex-wrap items-center justify-between gap-3"><span className="text-xs font-semibold text-white">{item.source}</span><span className="text-[10px] text-cyan-300">{Math.round(item.relevance * 100)}% match</span></div><p className="mt-1 break-words text-xs leading-5 text-dark-300">{item.text}</p></div>)}</div> : <p className="mt-2 text-xs text-dark-500">No indexed chunks returned yet. Upload and ingest a document to add evidence.</p>}
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Decision factors</h3><ul className="mt-2 space-y-1 text-xs text-dark-300">{result.decision_factors.map((factor) => <li key={factor}>• {factor}</li>)}</ul></div>
                <div><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Assumptions</h3><ul className="mt-2 space-y-1 text-xs text-dark-300">{result.assumptions.map((assumption) => <li key={assumption}>• {assumption}</li>)}</ul></div>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button type="button" onClick={handleExecution} disabled={executing || result.agents.every((agent) => agent.status === "completed")} className="min-h-[44px] flex-1 rounded-xl border border-brand-500/30 bg-brand-500/10 px-4 py-3 text-sm font-semibold text-brand-300 transition hover:bg-brand-500/20 disabled:cursor-not-allowed disabled:opacity-50">
                  {executing ? "Running agent council..." : result.agents.every((agent) => agent.status === "completed") ? "Agent council completed" : "Run agent council"}
                </button>
                <button type="button" onClick={handleReport} disabled={generatingReport} className="min-h-[44px] flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50">
                  {generatingReport ? "Synthesizing report..." : "Generate solution report"}
                </button>
              </div>
            </>
          )}
        </section>
      </div>
      {report && (
        <section className="mt-6 space-y-5 rounded-2xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4 sm:p-6">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Generated report</p><h2 className="mt-1 break-words text-xl font-bold text-white">{report.title}</h2><p className="mt-2 break-words text-sm text-dark-300">{report.summary}</p></div>
          <div><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Recommendation</h3><p className="mt-2 break-words text-sm leading-6 text-white">{report.recommendation}</p></div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2"><div><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Implementation</h3><ol className="mt-2 space-y-2 text-sm text-dark-200">{report.implementation_steps.map((step, index) => <li key={step}><span className="mr-2 text-emerald-400">{index + 1}.</span>{step}</li>)}</ol></div><div><h3 className="text-xs font-semibold uppercase tracking-wider text-dark-400">Cost and risks</h3><p className="mt-2 break-words text-sm text-white">{report.cost_estimate}</p><ul className="mt-3 space-y-2 text-sm text-dark-300">{report.risks.map((risk) => <li key={risk}>• {risk}</li>)}</ul></div></div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button type="button" onClick={handleCreateProject} className="min-h-[44px] rounded-xl bg-brand-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-brand-500">Create project from this report</button>
            <button type="button" onClick={handleExportReport} className="min-h-[44px] rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm font-semibold text-dark-200 transition hover:bg-white/[0.08] hover:text-white">Export Markdown</button>
          </div>
        </section>
      )}
    </ModuleLayout>
  );
}