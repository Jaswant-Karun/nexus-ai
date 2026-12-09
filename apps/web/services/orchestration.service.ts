export interface OrchestrationRequest {
  problem: string;
  context?: string;
}

export interface AgentStep {
  name: string;
  role: string;
  status: string;
  output: string;
}

export interface WorkflowNode {
  id: string;
  name: string;
  kind: string;
  status: string;
  depends_on: string[];
}

export interface EvidenceItem {
  title: string;
  source: string;
  relevance: string;
}

export interface WorkflowExecutionState {
  workflow_id: string;
  execution_id: string;
  status: string;
  current_node: string | null;
  completed_nodes: string[];
  failed_nodes: string[];
  start_time: string;
  end_time: string | null;
  agent_outputs: Record<string, string>;
  errors: string[];
  metrics: Record<string, number>;
  final_output: string | null;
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
}

export interface SolutionReport {
  request_id: string;
  title: string;
  summary: string;
  recommendation: string;
  implementation_steps: string[];
  cost_estimate: string;
  risks: string[];
}

async function postOrchestration<T>(
  action: "plan" | "execute" | "report",
  request: OrchestrationRequest,
): Promise<T> {
  const response = await fetch(`/api/orchestration/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });

  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string; detail?: string })
    | null;

  if (!response.ok || !payload) {
    const message =
      payload?.error ??
      payload?.detail ??
      `Orchestration ${action} failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return payload as T;
}

export async function createOrchestrationPlan(
  request: OrchestrationRequest,
): Promise<OrchestrationResponse> {
  return postOrchestration<OrchestrationResponse>("plan", request);
}

export async function executeAgentCouncil(
  request: OrchestrationRequest,
): Promise<OrchestrationResponse> {
  return postOrchestration<OrchestrationResponse>("execute", request);
}

export async function generateSolutionReport(
  request: OrchestrationRequest,
): Promise<SolutionReport> {
  return postOrchestration<SolutionReport>("report", request);
}
