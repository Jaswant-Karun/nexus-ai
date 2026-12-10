export interface OrchestrationRequest {
  problem: string;
  context?: string;
  clarifications?: Record<string, string>;
  documents?: string[];
  model?: string;
  execution_mode?: "auto" | "sequential" | "parallel";
  max_retries?: number;
  max_qc_revisions?: number;
  node_timeout_seconds?: number;
  request_id?: string;
}

export interface ProblemUnderstanding {
  objective: string;
  constraints: string[];
  expected_outcomes: string[];
  domain: string;
  complexity: "low" | "medium" | "high" | string;
  missing_information: string[];
  clarification_needed: boolean;
  clarification_questions: string[];
}

export interface SelectedAgentPlan {
  agent_type: string;
  name: string;
  reason: string;
  tools: string[];
  model: string;
  permissions: string[];
  parallel_group: number;
}

export interface AgentStep {
  name: string;
  agent_type?: string;
  role: string;
  reason?: string;
  status: string;
  output: string;
  tools?: string[];
  model_used?: string;
  duration_ms?: number;
  tokens_used?: number;
  attempts?: number;
  error?: string | null;
}

export interface WorkflowNode {
  id: string;
  name: string;
  kind: string;
  agent_type?: string;
  task?: string;
  status: string;
  depends_on: string[];
  tools?: string[];
  model?: string;
  execution_mode?: "sequential" | "parallel" | string;
  stage?: number;
  attempts?: number;
  duration_ms?: number;
  tokens_used?: number;
  output?: string;
  error?: string | null;
}

export interface EvidenceItem {
  title: string;
  source: string;
  relevance: string;
}

export interface ConfidenceAssessment {
  score: number;
  level: "low" | "medium" | "high" | string;
  basis: string[];
}

export interface ExplainabilityMetadata {
  workflow_summary: string;
  agent_selection_reasons: Record<string, string>;
  dag_edges: Array<{ from: string; to: string; reason: string }>;
  parallel_stages: string[][];
  retrieval_decisions: Record<string, boolean>;
  decision_factors: string[];
  validation_summary: string;
  confidence_basis: ConfidenceAssessment;
}

export interface CostAssessment {
  estimate: string;
  data_source: string;
  assumptions: string[];
  uncertainty: string;
}

export interface CriticSummary {
  verdict: string;
  overall_score: number;
  evaluation_method: string;
  scores: Record<string, number>;
  unsupported_claims: string[];
  contradictions: string[];
  missing_requirements: string[];
  weak_evidence: string[];
  flagged_assumptions: string[];
  incomplete_outputs: string[];
  suggestions: string[];
  passed: boolean;
}

export interface ValidationCheckItem {
  name: string;
  status: "pass" | "warn" | "fail" | string;
  details: string;
}

export interface ValidationSummary {
  valid: boolean;
  verdict: string;
  score: number;
  passed: boolean;
  evaluation_method: string;
  checks: ValidationCheckItem[];
  issues: Array<Record<string, unknown>>;
  schema_errors: string[];
  missing_sections: string[];
  citation_issues: string[];
  numerical_issues: string[];
  missing_or_failed_agents: string[];
  feedback: string;
}

export interface RecommendationAlternative {
  name: string;
  score?: number;
  pros?: string[];
  cons?: string[];
  risks?: string[];
  evidence_alignment?: string;
}

export interface RecommendationSummary {
  recommended_option: string;
  rationale: string;
  evaluation_method: string;
  evaluation_criteria: Array<{ name: string; weight?: number; description?: string }>;
  alternatives: RecommendationAlternative[];
  trade_offs: string[];
  uncertainty: {
    level?: string;
    reasons?: string[];
    missing_data?: string[];
  };
}

export interface QualityControlReport {
  critic?: CriticSummary | null;
  validation?: ValidationSummary | null;
  recommendation?: RecommendationSummary | null;
  warnings: string[];
  revision_attempts: number;
  max_revision_attempts: number;
  revision_history: Array<{
    attempt?: number;
    reasons?: string[];
    before_critic_verdict?: string;
    before_validation_verdict?: string;
    after_critic_verdict?: string;
    after_validation_verdict?: string;
  }>;
  loop_prevented: boolean;
}

export interface SolutionReport {
  request_id: string;
  execution_id?: string;
  title: string;
  summary: string;
  recommendation: string;
  implementation_steps: string[];
  cost_estimate: string;
  cost_assessment?: CostAssessment;
  risks: string[];
  alternatives?: RecommendationAlternative[];
  trade_offs?: string[];
  uncertainty?: {
    level?: string;
    reasons?: string[];
    missing_data?: string[];
  };
  confidence_score?: number;
  confidence_basis?: string[];
  validation_status?: string;
  evidence?: EvidenceItem[];
  generated_at?: string;
}

export interface WorkflowExecutionState {
  workflow_id: string;
  execution_id: string;
  status: string;
  current_node: string | null;
  completed_nodes: string[];
  failed_nodes: string[];
  cancelled_nodes?: string[];
  start_time: string;
  end_time: string | null;
  agent_outputs: Record<string, string>;
  errors: string[];
  metrics: Record<string, number>;
  final_output: string | null;
  cancelled?: boolean;
}

export interface OrchestrationResponse {
  request_id: string;
  problem: string;
  intent: string;
  domain: string;
  plan: string[];
  agents: AgentStep[];
  next_actions: string[];
  complexity: string;
  selected_tools: string[];
  rag_required: boolean;
  memory_required: boolean;
  external_search_required: boolean;
  validation_required: boolean;
  workflow: WorkflowNode[];
  evidence: EvidenceItem[];
  decision_factors: string[];
  assumptions: string[];
  confidence: number;
  validation_status: string;
  execution: WorkflowExecutionState;
  understanding?: ProblemUnderstanding | null;
  selected_agents?: SelectedAgentPlan[];
  explainability?: ExplainabilityMetadata | null;
  quality_control?: QualityControlReport | null;
  report?: SolutionReport | null;
}

export interface AwseExecutionSummary {
  execution_id: string;
  workflow_id: string;
  request_id: string;
  problem: string;
  domain: string;
  complexity: string;
  status: string;
  validation_status: string;
  confidence: number;
  total_nodes: number;
  completed_nodes: number;
  failed_nodes: number;
  start_time: string;
  end_time: string | null;
  has_report: boolean;
  selected_agents: string[];
}

import { authFetch } from "@/lib/auth-fetch";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await authFetch(url, { credentials: "include", ...init });
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string; detail?: string; data?: T })
    | null;

  if (!response.ok || payload === null) {
    const message =
      payload?.error ??
      payload?.detail ??
      `Request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return (payload.data !== undefined && (payload as Record<string, unknown>).execution === undefined
    ? payload.data
    : payload) as T;
}

export async function createOrchestrationPlan(
  request: OrchestrationRequest,
): Promise<OrchestrationResponse> {
  return requestJson<OrchestrationResponse>("/api/orchestration/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

export async function executeAgentCouncil(
  request: OrchestrationRequest,
): Promise<OrchestrationResponse> {
  return requestJson<OrchestrationResponse>("/api/orchestration/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

export async function generateSolutionReport(
  request: OrchestrationRequest,
): Promise<SolutionReport> {
  return requestJson<SolutionReport>("/api/orchestration/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
}

export async function listAwseExecutions(limit = 25): Promise<AwseExecutionSummary[]> {
  return requestJson<AwseExecutionSummary[]>(`/api/orchestration/executions?limit=${limit}`, {
    cache: "no-store",
  });
}

export async function getAwseExecutionDetail(executionId: string): Promise<OrchestrationResponse> {
  return requestJson<OrchestrationResponse>(
    `/api/orchestration/executions/${encodeURIComponent(executionId)}`,
    { cache: "no-store" },
  );
}

export async function cancelAwseExecution(executionId: string): Promise<OrchestrationResponse> {
  return requestJson<OrchestrationResponse>(
    `/api/orchestration/executions/${encodeURIComponent(executionId)}/cancel`,
    { method: "POST" },
  );
}

export async function retryAwseExecution(executionId: string): Promise<OrchestrationResponse> {
  return requestJson<OrchestrationResponse>(
    `/api/orchestration/executions/${encodeURIComponent(executionId)}/retry`,
    { method: "POST" },
  );
}
