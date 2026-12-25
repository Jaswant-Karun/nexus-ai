export interface AgentToolInfo {
  name: string;
  description: string;
  required_permission: string;
  read_only: boolean;
}

export interface AgentMetricsInfo {
  agent_type: string;
  total_runs: number;
  success_runs: number;
  failed_runs: number;
  total_tokens: number;
  total_cost_usd: number;
  avg_duration_ms: number;
  success_rate: number;
  last_run_at: string | null;
}

export interface RegisteredAgentSpec {
  type: string;
  folder: string;
  name: string;
  version: string;
  category: string;
  responsibility: string;
  description: string;
  icon: string;
  enabled: boolean;
  temperature: number;
  permissions: string[];
  tools: AgentToolInfo[];
  model_requirements: {
    default_model: string;
    preferred_task_type: string;
    min_context_tokens: number;
    requires_json: boolean;
    fallback_models: string[];
  };
  policy: {
    timeout_seconds: number;
    max_retries: number;
    backoff_seconds: number;
    isolate_failures: boolean;
  };
  use_in: string[];
  example_task: string;
  input_schema_summary: Record<string, string>;
  output_schema_summary: Record<string, string>;
  metrics: AgentMetricsInfo;
}

export interface AgentLogRecord {
  timestamp: string;
  level: string;
  event: string;
  message: string;
  agent_type: string;
  metadata?: Record<string, unknown>;
  execution_id?: string;
  agent?: string;
  status?: string;
  duration_ms?: number;
  model_used?: string;
}

export interface AgentExecutionRecord {
  execution_id: string;
  agent: string;
  agent_type: string;
  version: string;
  task: string;
  status: string;
  success: boolean;
  answer?: string;
  data?: Record<string, unknown>;
  model_used: string;
  provider_used: string;
  tokens_used: number;
  cost_usd: number;
  duration_ms: number;
  retries: number;
  fallback_used?: boolean;
  error?: string | null;
  logs?: AgentLogRecord[];
  timestamp: string;
}

export interface CustomDbAgent {
  id: string;
  name: string;
  description: string;
  status: string;
  config: Record<string, unknown> | null;
  createdAt: string;
  _count?: { conversations?: number };
}

export const agentsSubnav = [
  { label: 'Agent Fleet', href: '/agents' },
  { label: 'Create Agent', href: '/agents/create' },
  { label: 'Marketplace', href: '/agents/marketplace' },
  { label: 'Agent Memory', href: '/agents/memory' },
  { label: 'Performance', href: '/agents/performance' },
  { label: 'Audit Logs', href: '/agents/logs' },
  { label: 'Fleet Settings', href: '/agents/settings' },
];

export const adminSubnav = [
  { label: 'Overview', href: '/admin' },
  { label: 'Users & RBAC', href: '/admin/users' },
  { label: 'Orgs & Billing', href: '/admin/organizations' },
  { label: 'Agents', href: '/admin/agents' },
  { label: 'AI Models', href: '/admin/models' },
  { label: 'Prompts', href: '/admin/prompts' },
  { label: 'Workflows', href: '/admin/workflows' },
  { label: 'Analytics', href: '/admin/analytics' },
  { label: 'Audit Logs', href: '/admin/logs' },
  { label: 'Security', href: '/admin/security' },
  { label: 'System Health', href: '/admin/system' },
  { label: 'Storage & Backups', href: '/admin/storage' },
  { label: 'Search Index', href: '/admin/search' },
  { label: 'Features & Settings', href: '/admin/settings' },
];

export function formatDuration(ms?: number | null): string {
  if (!ms || ms <= 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function statusBadgeClass(status?: string): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'completed' || s === 'active' || s === 'enabled' || s === 'online') {
    return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30';
  }
  if (s === 'timeout' || s === 'disabled' || s === 'paused' || s === 'warning') {
    return 'text-amber-300 bg-amber-500/15 border-amber-500/30';
  }
  if (s === 'failed' || s === 'forbidden' || s === 'error') {
    return 'text-rose-300 bg-rose-500/15 border-rose-500/30';
  }
  return 'text-slate-300 bg-slate-500/15 border-slate-500/30';
}
