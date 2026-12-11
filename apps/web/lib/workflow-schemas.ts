export type DagNodeKind =
  | "trigger"
  | "agent"
  | "search"
  | "document"
  | "condition"
  | "validation"
  | "approval"
  | "action"
  | "transform"
  | "n8n"
  | "webhook";

export type NodeErrorPolicy = "fail" | "continue" | "fallback";

export interface WorkflowFieldSchema {
  type?: "string" | "number" | "boolean" | "object" | "array";
  description?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, WorkflowFieldSchema>;
}

export interface DagNodeConfig extends Record<string, unknown> {
  description?: string;
  model?: string;
  agentType?: string;
  systemPrompt?: string;
  prompt?: string;
  query?: string;
  searchMode?: "all" | "workspace" | "external" | "semantic";
  topK?: number;
  expression?: string;
  requiredFields?: string[];
  failOnInvalid?: boolean;
  schema?: WorkflowFieldSchema;
  approvalPrompt?: string;
  approverRoles?: string[];
  inputMapping?: Record<string, unknown>;
  outputTemplate?: unknown;
  actionType?: "transform" | "http" | "n8n";
  webhookUrl?: string;
  method?: "GET" | "POST" | "PUT";
  required?: boolean;
  retryCount?: number;
  retryBackoffMs?: number;
  timeoutMs?: number;
  onError?: NodeErrorPolicy;
  fallbackOutput?: unknown;
}

export interface DagNode {
  id: string;
  kind: DagNodeKind;
  label: string;
  config: DagNodeConfig;
  position: { x: number; y: number };
}

export interface DagEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  condition?: string;
}

export interface DagValidationResult {
  valid: boolean;
  errors: string[];
  waves: string[][];
  topologicalOrder: string[];
  cycleNodes: string[];
}

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ExecutionEvalContext {
  input: Record<string, unknown>;
  nodes: Record<string, Record<string, unknown>>;
}

// ─── DAG Validation & Wave Resolution (Kahn's Algorithm) ─────────────────────

export function normalizeDagNodes(raw: unknown): DagNode[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item, idx) => ({
      id: String(item.id ?? `node_${idx + 1}`).trim(),
      kind: String(item.kind ?? "action").toLowerCase() as DagNodeKind,
      label: String(item.label ?? item.name ?? `Node ${idx + 1}`).trim(),
      config:
        typeof item.config === "object" && item.config !== null
          ? ({ ...item.config } as DagNodeConfig)
          : {},
      position:
        typeof item.position === "object" &&
        item.position !== null &&
        typeof (item.position as { x?: unknown }).x === "number" &&
        typeof (item.position as { y?: unknown }).y === "number"
          ? (item.position as { x: number; y: number })
          : { x: idx, y: 0 },
    }));
}

export function normalizeDagEdges(raw: unknown): DagEdge[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item, idx) => ({
      id: String(item.id ?? `edge_${idx + 1}`).trim(),
      source: String(item.source ?? "").trim(),
      target: String(item.target ?? "").trim(),
      ...(typeof item.label === "string" && item.label.trim() ? { label: item.label.trim() } : {}),
      ...(typeof item.condition === "string" && item.condition.trim()
        ? { condition: item.condition.trim() }
        : {}),
    }));
}

export function validateWorkflowDag(nodes: DagNode[], edges: DagEdge[]): DagValidationResult {
  const errors: string[] = [];
  if (nodes.length === 0) {
    return {
      valid: false,
      errors: ["Workflow must contain at least one node."],
      waves: [],
      topologicalOrder: [],
      cycleNodes: [],
    };
  }

  const nodeIds = new Set<string>();
  for (const node of nodes) {
    if (!node.id) {
      errors.push("Every workflow node must have a non-empty id.");
      continue;
    }
    if (nodeIds.has(node.id)) {
      errors.push(`Duplicate node id detected: "${node.id}".`);
    }
    nodeIds.add(node.id);
  }

  const adj = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  for (const id of nodeIds) {
    adj.set(id, []);
    inDegree.set(id, 0);
  }

  for (const edge of edges) {
    if (!edge.source || !edge.target) {
      errors.push(`Edge "${edge.id}" must specify both source and target.`);
      continue;
    }
    if (!nodeIds.has(edge.source)) {
      errors.push(`Edge "${edge.id}" references missing source node "${edge.source}".`);
      continue;
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(`Edge "${edge.id}" references missing target node "${edge.target}".`);
      continue;
    }
    if (edge.source === edge.target) {
      errors.push(`Self-loop edge detected on node "${edge.source}".`);
      continue;
    }
    adj.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  if (errors.length > 0) {
    return { valid: false, errors, waves: [], topologicalOrder: [], cycleNodes: [] };
  }

  const waves: string[][] = [];
  const topologicalOrder: string[] = [];
  let frontier = Array.from(nodeIds).filter((id) => (inDegree.get(id) ?? 0) === 0);

  while (frontier.length > 0) {
    waves.push(frontier);
    topologicalOrder.push(...frontier);
    const nextFrontier: string[] = [];
    for (const u of frontier) {
      for (const v of adj.get(u) ?? []) {
        const nextDeg = (inDegree.get(v) ?? 0) - 1;
        inDegree.set(v, nextDeg);
        if (nextDeg === 0) {
          nextFrontier.push(v);
        }
      }
    }
    frontier = nextFrontier;
  }

  if (topologicalOrder.length !== nodeIds.size) {
    const cycleNodes = Array.from(nodeIds).filter((id) => !topologicalOrder.includes(id));
    return {
      valid: false,
      errors: [`Cycle detected in workflow DAG involving node(s): ${cycleNodes.join(", ")}.`],
      waves: [],
      topologicalOrder: [],
      cycleNodes,
    };
  }

  return { valid: true, errors: [], waves, topologicalOrder, cycleNodes: [] };
}

// ─── JSON Schema Validation ──────────────────────────────────────────────────

export function validateAgainstSchema(
  value: unknown,
  schema?: WorkflowFieldSchema | null,
  pathPrefix = "input",
): SchemaValidationResult {
  if (!schema || typeof schema !== "object") {
    return { valid: true, errors: [] };
  }

  const errors: string[] = [];

  if (schema.type) {
    const actualType = Array.isArray(value)
      ? "array"
      : value === null
        ? "null"
        : typeof value;
    if (actualType !== schema.type) {
      errors.push(`${pathPrefix} must be of type ${schema.type} (got ${actualType}).`);
      return { valid: false, errors };
    }
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    if (!schema.enum.includes(value)) {
      errors.push(`${pathPrefix} must be one of: ${schema.enum.join(", ")}.`);
    }
  }

  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) {
      errors.push(`${pathPrefix} must have length >= ${schema.minLength}.`);
    }
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
      errors.push(`${pathPrefix} must have length <= ${schema.maxLength}.`);
    }
    if (schema.pattern) {
      try {
        const re = new RegExp(schema.pattern);
        if (!re.test(value)) {
          errors.push(`${pathPrefix} does not match required pattern ${schema.pattern}.`);
        }
      } catch {
        errors.push(`${pathPrefix} has invalid regex pattern in schema.`);
      }
    }
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      errors.push(`${pathPrefix} must be >= ${schema.minimum}.`);
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      errors.push(`${pathPrefix} must be <= ${schema.maximum}.`);
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        const fieldVal = record[reqKey];
        if (
          fieldVal === undefined ||
          fieldVal === null ||
          (typeof fieldVal === "string" && fieldVal.trim() === "")
        ) {
          errors.push(`Missing required field "${pathPrefix}.${reqKey}".`);
        }
      }
    }

    if (schema.properties && typeof schema.properties === "object") {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (record[propKey] !== undefined) {
          const child = validateAgainstSchema(record[propKey], propSchema, `${pathPrefix}.${propKey}`);
          errors.push(...child.errors);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

// ─── Path Lookup & Template Interpolation ────────────────────────────────────

export function lookupContextPath(pathExpr: string, ctx: ExecutionEvalContext): unknown {
  const trimmed = pathExpr.trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith("len(") && trimmed.endsWith(")")) {
    const inner = lookupContextPath(trimmed.slice(4, -1), ctx);
    if (Array.isArray(inner) || typeof inner === "string") return inner.length;
    if (inner && typeof inner === "object") return Object.keys(inner).length;
    return 0;
  }

  const root: Record<string, unknown> = { input: ctx.input, nodes: ctx.nodes };
  const parts = trimmed.split(".").filter(Boolean);
  let cur: unknown = root;

  // Support shorthand nodeId.field when not prefixed with input./nodes.
  if (parts[0] && parts[0] !== "input" && parts[0] !== "nodes" && ctx.nodes[parts[0]] !== undefined) {
    cur = ctx.nodes;
  } else if (parts[0] && parts[0] !== "input" && parts[0] !== "nodes" && ctx.input[parts[0]] !== undefined) {
    cur = ctx.input;
  }

  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function resolveTemplates(value: unknown, ctx: ExecutionEvalContext): unknown {
  if (typeof value === "string") {
    const exactMatch = value.match(/^\{\{\s*([^{}]+?)\s*\}\}$/);
    if (exactMatch) {
      const resolved = lookupContextPath(exactMatch[1], ctx);
      return resolved !== undefined ? resolved : "";
    }
    return value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, expr: string) => {
      const resolved = lookupContextPath(expr, ctx);
      if (resolved === undefined || resolved === null) return "";
      return typeof resolved === "object" ? JSON.stringify(resolved) : String(resolved);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveTemplates(item, ctx));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveTemplates(v, ctx);
    }
    return out;
  }
  return value;
}

// ─── Safe Condition Expression Evaluator (Zero eval/Function) ─────────────────

type Token =
  | { type: "op"; val: string }
  | { type: "paren"; val: "(" | ")" }
  | { type: "num"; val: number }
  | { type: "str"; val: string }
  | { type: "bool"; val: boolean }
  | { type: "null" }
  | { type: "ident"; val: string };

function tokenizeCondition(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", val: ch });
      i += 1;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (["&&", "||", "==", "!=", ">=", "<="].includes(two)) {
      tokens.push({ type: "op", val: two });
      i += 2;
      continue;
    }
    if (ch === "!" || ch === ">" || ch === "<") {
      tokens.push({ type: "op", val: ch });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let buf = "";
      while (i < expr.length && expr[i] !== quote) {
        if (expr[i] === "\\" && i + 1 < expr.length) {
          buf += expr[i + 1];
          i += 2;
        } else {
          buf += expr[i];
          i += 1;
        }
      }
      i += 1;
      tokens.push({ type: "str", val: buf });
      continue;
    }
    const numMatch = expr.slice(i).match(/^-?\d+(?:\.\d+)?/);
    if (numMatch) {
      tokens.push({ type: "num", val: Number(numMatch[0]) });
      i += numMatch[0].length;
      continue;
    }
    const identMatch = expr.slice(i).match(/^[A-Za-z_][A-Za-z0-9_.\-]*(?:\([^)]*\))?/);
    if (identMatch) {
      const raw = identMatch[0];
      const lower = raw.toLowerCase();
      if (lower === "true") tokens.push({ type: "bool", val: true });
      else if (lower === "false") tokens.push({ type: "bool", val: false });
      else if (lower === "null" || lower === "none") tokens.push({ type: "null" });
      else if (lower === "and") tokens.push({ type: "op", val: "&&" });
      else if (lower === "or") tokens.push({ type: "op", val: "||" });
      else if (lower === "not") tokens.push({ type: "op", val: "!" });
      else if (lower === "contains" || lower === "startswith") tokens.push({ type: "op", val: lower });
      else tokens.push({ type: "ident", val: raw });
      i += raw.length;
      continue;
    }
    throw new Error(`Unexpected character '${ch}' in condition expression "${expr}".`);
  }
  return tokens;
}

export function evaluateConditionExpression(
  expression: string,
  ctx: ExecutionEvalContext,
): boolean {
  const trimmed = expression.trim();
  if (!trimmed) return true;
  if (trimmed.toLowerCase() === "always" || trimmed.toLowerCase() === "default") return true;

  const tokens = tokenizeCondition(trimmed);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parsePrimary(): unknown {
    const tok = peek();
    if (!tok) return undefined;
    if (tok.type === "paren" && tok.val === "(") {
      consume();
      const val = parseOr();
      const close = peek();
      if (close?.type === "paren" && close.val === ")") consume();
      return val;
    }
    consume();
    if (tok.type === "num" || tok.type === "str" || tok.type === "bool") return tok.val;
    if (tok.type === "null") return null;
    if (tok.type === "ident") return lookupContextPath(tok.val, ctx);
    return undefined;
  }

  function parseUnary(): unknown {
    const tok = peek();
    if (tok?.type === "op" && tok.val === "!") {
      consume();
      return !Boolean(parseUnary());
    }
    return parsePrimary();
  }

  function parseComparison(): unknown {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (
        tok?.type === "op" &&
        ["==", "!=", ">=", "<=", ">", "<", "contains", "startswith"].includes(tok.val)
      ) {
        consume();
        const right = parseUnary();
        switch (tok.val) {
          case "==":
            left = left == right; // eslint-disable-line eqeqeq
            break;
          case "!=":
            left = left != right; // eslint-disable-line eqeqeq
            break;
          case ">":
            left = Number(left) > Number(right);
            break;
          case ">=":
            left = Number(left) >= Number(right);
            break;
          case "<":
            left = Number(left) < Number(right);
            break;
          case "<=":
            left = Number(left) <= Number(right);
            break;
          case "contains":
            left = Array.isArray(left)
              ? left.includes(right)
              : String(left ?? "").toLowerCase().includes(String(right ?? "").toLowerCase());
            break;
          case "startswith":
            left = String(left ?? "").toLowerCase().startsWith(String(right ?? "").toLowerCase());
            break;
        }
      } else {
        break;
      }
    }
    return left;
  }

  function parseAnd(): unknown {
    let left = parseComparison();
    while (true) {
      const tok = peek();
      if (!tok || tok.type !== "op" || tok.val !== "&&") break;
      consume();
      const right = parseComparison();
      left = Boolean(left) && Boolean(right);
    }
    return left;
  }

  function parseOr(): unknown {
    let left = parseAnd();
    while (true) {
      const tok = peek();
      if (!tok || tok.type !== "op" || tok.val !== "||") break;
      consume();
      const right = parseAnd();
      left = Boolean(left) || Boolean(right);
    }
    return left;
  }

  return Boolean(parseOr());
}

// ─── Reusable Production Workflow Blueprints ─────────────────────────────────

export interface WorkflowBlueprint {
  id: string;
  title: string;
  category: string;
  description: string;
  agents: string[];
  inputSchema: WorkflowFieldSchema;
  outputSchema: WorkflowFieldSchema;
  nodes: DagNode[];
  edges: DagEdge[];
}

export const WORKFLOW_BLUEPRINTS: WorkflowBlueprint[] = [
  {
    id: "tpl-multi-agent-consensus",
    title: "Parallel Research, RAG & Validated Release Pipeline",
    category: "Engineering",
    description:
      "Validates input schema, runs Workspace Search & Document RAG in parallel, synthesizes via AI Agent, audits via Validation Gate, and pauses for Human Approval.",
    agents: ["Research Agent", "Document RAG", "Validator", "Human Approval"],
    inputSchema: {
      type: "object",
      required: ["topic"],
      properties: {
        topic: { type: "string", minLength: 4 },
        requireApproval: { type: "boolean" },
      },
    },
    outputSchema: {
      type: "object",
      required: ["summary"],
      properties: {
        summary: { type: "string", minLength: 10 },
      },
    },
    nodes: [
      {
        id: "n_trigger",
        kind: "trigger",
        label: "Manual / API Input Trigger",
        config: { description: "Validates initial workflow payload against input schema." },
        position: { x: 0, y: 1 },
      },
      {
        id: "n_search",
        kind: "search",
        label: "Workspace & External Search",
        config: {
          description: "Finds matching projects, conversations, and external evidence.",
          query: "{{input.topic}}",
          searchMode: "all",
          topK: 5,
          retryCount: 1,
          timeoutMs: 12000,
        },
        position: { x: 1, y: 0 },
      },
      {
        id: "n_docs",
        kind: "document",
        label: "Document RAG Retrieval",
        config: {
          description: "Retrieves relevant indexed knowledge chunks from PostgreSQL/Qdrant.",
          query: "{{input.topic}}",
          topK: 5,
          retryCount: 1,
          timeoutMs: 12000,
        },
        position: { x: 1, y: 2 },
      },
      {
        id: "n_agent",
        kind: "agent",
        label: "Synthesizer Agent",
        config: {
          description: "Synthesizes search & RAG evidence into an actionable architecture brief.",
          agentType: "research",
          model: "auto",
          prompt:
            "Analyze the topic '{{input.topic}}' using retrieved search evidence ({{nodes.n_search.resultCount}} hits) and document knowledge ({{nodes.n_docs.hitCount}} chunks). Provide a concise engineering recommendation.",
          retryCount: 1,
          timeoutMs: 30000,
        },
        position: { x: 2, y: 1 },
      },
      {
        id: "n_validate",
        kind: "validation",
        label: "Schema & Quality Validator",
        config: {
          description: "Verifies synthesized summary meets schema requirements.",
          requiredFields: ["summary"],
          failOnInvalid: true,
        },
        position: { x: 3, y: 1 },
      },
      {
        id: "n_branch",
        kind: "condition",
        label: "Approval Gate Check",
        config: {
          description: "Routes to human approval if requireApproval == true, otherwise finalizes.",
          expression: "input.requireApproval == true",
        },
        position: { x: 4, y: 1 },
      },
      {
        id: "n_approve",
        kind: "approval",
        label: "Reviewer Approval Step",
        config: {
          description: "Pauses pipeline for authorized operator review before publishing.",
          approvalPrompt: "Approve synthesized architecture report for {{input.topic}}?",
          approverRoles: ["ADMIN", "MEMBER"],
        },
        position: { x: 5, y: 0 },
      },
      {
        id: "n_finish",
        kind: "action",
        label: "Finalize Deliverable Output",
        config: {
          description: "Formats final workflow deliverable output cleanly.",
          outputTemplate: {
            summary: "{{nodes.n_agent.summary}}",
            searchHits: "{{nodes.n_search.resultCount}}",
            documentChunks: "{{nodes.n_docs.hitCount}}",
            validationPassed: "{{nodes.n_validate.valid}}",
          },
        },
        position: { x: 6, y: 1 },
      },
    ],
    edges: [
      { id: "e1", source: "n_trigger", target: "n_search", label: "Parallel Search" },
      { id: "e2", source: "n_trigger", target: "n_docs", label: "Parallel RAG" },
      { id: "e3", source: "n_search", target: "n_agent", label: "Search Context" },
      { id: "e4", source: "n_docs", target: "n_agent", label: "RAG Chunks" },
      { id: "e5", source: "n_agent", target: "n_validate", label: "Validate Output" },
      { id: "e6", source: "n_validate", target: "n_branch", label: "Check Policy" },
      { id: "e7", source: "n_branch", target: "n_approve", label: "Approval Required", condition: "true" },
      { id: "e8", source: "n_branch", target: "n_finish", label: "Auto-Approve", condition: "false" },
      { id: "e9", source: "n_approve", target: "n_finish", label: "Approved" },
    ],
  },
  {
    id: "tpl-continuous-rag-sync",
    title: "Knowledge Base Verification & Summary Pipeline",
    category: "Data & RAG",
    description:
      "Queries indexed organizational documents, validates coverage, and produces a structured summary.",
    agents: ["Document RAG", "Validator", "Summarizer Agent"],
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", minLength: 3 },
      },
    },
    outputSchema: {
      type: "object",
      required: ["summary"],
      properties: {
        summary: { type: "string", minLength: 5 },
      },
    },
    nodes: [
      { id: "n1", kind: "trigger", label: "Query Trigger", config: {}, position: { x: 0, y: 0 } },
      {
        id: "n2",
        kind: "document",
        label: "Semantic Document Search",
        config: { query: "{{input.query}}", topK: 6 },
        position: { x: 1, y: 0 },
      },
      {
        id: "n3",
        kind: "agent",
        label: "Document Summarizer",
        config: {
          agentType: "summarizer",
          model: "auto",
          prompt: "Summarize knowledge retrieved for '{{input.query}}' across {{nodes.n2.hitCount}} chunks.",
        },
        position: { x: 2, y: 0 },
      },
      {
        id: "n4",
        kind: "validation",
        label: "Verify Output Contract",
        config: { requiredFields: ["summary"] },
        position: { x: 3, y: 0 },
      },
    ],
    edges: [
      { id: "e1", source: "n1", target: "n2", label: "Retrieve" },
      { id: "e2", source: "n2", target: "n3", label: "Summarize" },
      { id: "e3", source: "n3", target: "n4", label: "Validate" },
    ],
  },
];

