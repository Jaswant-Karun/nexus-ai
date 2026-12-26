import { prisma } from "@/lib/prisma";
import { getModel } from "@/lib/ai/config";
import { chat as completeWithFallback } from "@/lib/ai/nexus";
import { answerKnowledgeQuestion, searchKnowledgeDocuments } from "@/lib/document-pipeline";
import { executeN8nAgent } from "@/lib/n8n";
import { notifyWorkflowOutcome } from "@/lib/notification-service";
import { acquireRedisLock, pingRedis } from "@/lib/redis";
import { executeUnifiedSearch, validateExternalUrl } from "@/lib/search-engine";
import { assertSafeOutboundUrl } from "@/lib/url-security";
import {
  evaluateConditionExpression,
  lookupContextPath,
  normalizeDagEdges,
  normalizeDagNodes,
  resolveTemplates,
  validateAgainstSchema,
  validateWorkflowDag,
  type DagEdge,
  type DagNode,
  type ExecutionEvalContext,
  type WorkflowFieldSchema,
} from "@/lib/workflow-schemas";

const activeControllers = new Map<string, AbortController>();

class ExecutionCancelledError extends Error {
  constructor(message = "Execution cancelled by user.") {
    super(message);
    this.name = "ExecutionCancelledError";
  }
}

class NodeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Node execution timed out after ${timeoutMs}ms.`);
    this.name = "NodeTimeoutError";
  }
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ExecutionCancelledError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ExecutionCancelledError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function appendLog(
  executionId: string,
  level: "INFO" | "WARN" | "ERROR",
  event: string,
  message: string,
  nodeId?: string,
  metadata?: Record<string, unknown>,
) {
  await prisma.workflowExecutionLog.create({
    data: {
      executionId,
      nodeId: nodeId ?? null,
      level,
      event,
      message,
      metadata: (metadata ?? undefined) as never,
    },
  });
}

function normalizeJsonObject(val: unknown): Record<string, unknown> {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return {};
}

function isEdgeActive(
  edge: DagEdge,
  nodeById: Map<string, DagNode>,
  nodeStatuses: Map<string, string>,
  evalCtx: ExecutionEvalContext,
): boolean {
  const srcStatus = nodeStatuses.get(edge.source);
  if (srcStatus !== "COMPLETED") {
    return false;
  }

  if (!edge.condition) return true;
  const cond = edge.condition.trim();
  const srcNode = nodeById.get(edge.source);
  const srcOut = evalCtx.nodes[edge.source] ?? {};

  if (srcNode?.kind === "condition" && (cond.toLowerCase() === "true" || cond.toLowerCase() === "false")) {
    const matched = Boolean(srcOut.matched);
    return cond.toLowerCase() === "true" ? matched : !matched;
  }

  return evaluateConditionExpression(cond, evalCtx);
}

interface NodeRunResult {
  output: Record<string, unknown>;
  tokensUsed?: number;
  costUsd?: number;
  pausedForApproval?: boolean;
}

async function executeSingleNode(params: {
  node: DagNode;
  triggerType: string;
  userId: string;
  organizationId: string;
  workflowExecutionId?: string;
  workflowInputSchema?: WorkflowFieldSchema | null;
  evalCtx: ExecutionEvalContext;
  signal: AbortSignal;
}): Promise<NodeRunResult> {
  const { node, evalCtx, triggerType, userId, organizationId, signal } = params;
  if (signal.aborted) throw new ExecutionCancelledError();

  const resolvedConfig = resolveTemplates(node.config, evalCtx) as Record<string, unknown>;

  switch (node.kind) {
    case "trigger": {
      const schema =
        (node.config.inputSchema as WorkflowFieldSchema | undefined) ?? params.workflowInputSchema;
      const check = validateAgainstSchema(evalCtx.input, schema, "input");
      if (!check.valid) {
        throw new Error(`Trigger input schema validation failed: ${check.errors.join(" ")}`);
      }
      return {
        output: {
          triggerType,
          input: evalCtx.input,
          validated: true,
          timestamp: new Date().toISOString(),
        },
      };
    }

    case "search": {
      const query = String(
        resolvedConfig.query ?? evalCtx.input.query ?? evalCtx.input.topic ?? node.label,
      ).trim();
      if (!query) {
        throw new Error(`Search node "${node.label}" requires a query.`);
      }
      const mode =
        (resolvedConfig.searchMode as "all" | "workspace" | "external" | "semantic" | undefined) ??
        "workspace";
      const topK = Number(resolvedConfig.topK ?? 5);
      const searchRes = await executeUnifiedSearch({
        input: { query, mode, topK },
        userId,
        organizationId,
        kind: "search",
      });
      return {
        output: {
          query: searchRes.query,
          mode: searchRes.mode,
          providerUsed: searchRes.providerUsed,
          resultCount: searchRes.results.length,
          results: searchRes.results,
          evidenceClaims: searchRes.evidence,
        },
      };
    }

    case "document": {
      const query = String(
        resolvedConfig.query ?? evalCtx.input.query ?? evalCtx.input.topic ?? node.label,
      ).trim();
      if (!query) {
        throw new Error(`Document RAG node "${node.label}" requires a query.`);
      }
      const topK = Number(resolvedConfig.topK ?? 5);
      const ragMode = (resolvedConfig.ragMode as "hybrid" | "semantic" | "keyword" | undefined) ?? "hybrid";
      const searchOut = await searchKnowledgeDocuments({
        query,
        organizationId,
        userId,
        operation: "search",
        mode: ragMode,
        topK,
      });

      let answer: string | undefined;
      let citations: unknown[] = [];
      let grounded = searchOut.hits.length > 0;

      if (resolvedConfig.generateAnswer === true && searchOut.hits.length > 0) {
        const qa = await answerKnowledgeQuestion({
          query,
          organizationId,
          userId,
          mode: ragMode,
          topK,
          model: typeof resolvedConfig.model === "string" ? resolvedConfig.model : undefined,
        });
        answer = qa.answer;
        citations = qa.citations;
        grounded = qa.grounded;
      }

      return {
        output: {
          query,
          modeUsed: searchOut.modeUsed,
          reranked: searchOut.reranked,
          hitCount: searchOut.hits.length,
          hits: searchOut.hits,
          grounded,
          ...(answer ? { answer, citations } : {}),
        },
      };
    }

    case "agent": {
      const prompt = String(
        resolvedConfig.prompt ??
          resolvedConfig.description ??
          evalCtx.input.prompt ??
          evalCtx.input.topic ??
          node.label,
      ).trim();
      const systemPrompt =
        typeof resolvedConfig.systemPrompt === "string" && resolvedConfig.systemPrompt.trim()
          ? resolvedConfig.systemPrompt.trim()
          : `You are the NEXUS ${String(resolvedConfig.agentType ?? "specialist")} agent executing step "${node.label}". Return clear, accurate, factual output grounded in the provided context.`;

      const upstreamSummary = JSON.stringify({
        input: evalCtx.input,
        upstreamNodes: evalCtx.nodes,
      }).slice(0, 8000);

      const modelId =
        typeof resolvedConfig.model === "string" && resolvedConfig.model.trim()
          ? resolvedConfig.model.trim()
          : "auto";
      const responseFormat = resolvedConfig.responseFormat === "json" ? "json" : "text";
      const timeoutMs = Number(resolvedConfig.timeoutMs ?? 30_000);
      const agentType = String(resolvedConfig.agentType ?? "agent");
      const agentStartedAt = Date.now();

      try {
        const aiRes = await completeWithFallback({
          model: modelId,
          systemPrompt,
          messages: [
            {
              role: "user",
              content: `${prompt}\n\nContext JSON:\n${upstreamSummary}`,
            },
          ],
          responseFormat,
          timeoutMs,
          usageContext: {
            organizationId,
            userId,
            source: "workflow",
            metadata: { workflowExecutionId: params.workflowExecutionId, nodeId: node.id, agentType },
          },
        });

        const modelDef = getModel(aiRes.model);
        const costUsd = modelDef
          ? (aiRes.usage.promptTokens * modelDef.costPer1kIn +
              aiRes.usage.completionTokens * modelDef.costPer1kOut) /
            1000
          : 0;
        const durationMs = Date.now() - agentStartedAt;

        await prisma.agentExecution
          .create({
            data: {
              organizationId,
              userId,
              agentType,
              agentName: node.label || agentType,
              task: prompt.slice(0, 2000),
              status: "completed",
              success: true,
              modelUsed: aiRes.model,
              providerUsed: aiRes.provider,
              tokensUsed: aiRes.usage.totalTokens,
              costUsd: Number(costUsd.toFixed(6)),
              durationMs,
              retries: 0,
              fallbackUsed: Boolean(aiRes.fellBack),
              workflowExecutionId: params.workflowExecutionId ?? null,
            },
          })
          .catch(() => undefined);

        let parsedJson: Record<string, unknown> | null = null;
        if (responseFormat === "json") {
          try {
            const parsed = JSON.parse(aiRes.content);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              parsedJson = parsed as Record<string, unknown>;
            }
          } catch {
            // Keep raw content if model returned text instead of strict JSON
          }
        }

        return {
          output: {
            ...(parsedJson ?? {}),
            summary: (parsedJson?.summary as string | undefined) ?? aiRes.content,
            content: aiRes.content,
            model: aiRes.model,
            provider: aiRes.provider,
            agentType,
          },
          tokensUsed: aiRes.usage.totalTokens,
          costUsd: Number(costUsd.toFixed(6)),
        };
      } catch (err) {
        const durationMs = Date.now() - agentStartedAt;
        const msg = err instanceof Error ? err.message : String(err);
        await prisma.agentExecution
          .create({
            data: {
              organizationId,
              userId,
              agentType,
              agentName: node.label || agentType,
              task: prompt.slice(0, 2000),
              status: "failed",
              success: false,
              modelUsed: modelId,
              providerUsed: "",
              tokensUsed: 0,
              costUsd: 0,
              durationMs,
              retries: 0,
              fallbackUsed: false,
              error: msg.slice(0, 1500),
              workflowExecutionId: params.workflowExecutionId ?? null,
            },
          })
          .catch(() => undefined);
        throw err;
      }
    }

    case "condition": {
      const expr = String(resolvedConfig.expression ?? "true").trim();
      const matched = evaluateConditionExpression(expr, evalCtx);
      return {
        output: {
          expression: expr,
          matched,
          branch: matched ? "true" : "false",
        },
      };
    }

    case "validation": {
      const targetPath = typeof resolvedConfig.inputPath === "string" ? resolvedConfig.inputPath : "";
      const targetObj: Record<string, unknown> = targetPath
        ? normalizeJsonObject(lookupContextPath(targetPath, evalCtx))
        : Object.assign({}, evalCtx.input, ...Object.values(evalCtx.nodes));

      const errors: string[] = [];
      const checkedFields: string[] = [];

      if (Array.isArray(node.config.requiredFields)) {
        for (const field of node.config.requiredFields) {
          const key = String(field).trim();
          if (!key) continue;
          checkedFields.push(key);
          const v = targetObj[key];
          if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) {
            errors.push(`Validation missing required field "${key}".`);
          }
        }
      }

      if (node.config.schema) {
        const schemaRes = validateAgainstSchema(
          targetObj,
          node.config.schema as WorkflowFieldSchema,
          targetPath || "output",
        );
        errors.push(...schemaRes.errors);
      }

      if (typeof node.config.expression === "string" && node.config.expression.trim()) {
        const ok = evaluateConditionExpression(node.config.expression, evalCtx);
        if (!ok) {
          errors.push(`Validation assertion failed: ${node.config.expression}`);
        }
      }

      const valid = errors.length === 0;
      const failOnInvalid = node.config.failOnInvalid !== false;
      if (!valid && failOnInvalid) {
        throw new Error(errors.join(" "));
      }

      return {
        output: {
          valid,
          errors,
          checkedFields,
        },
      };
    }

    case "approval": {
      return {
        pausedForApproval: true,
        output: {
          approvalRequired: true,
          approvalPrompt: String(
            resolvedConfig.approvalPrompt ?? `Approval required to continue past "${node.label}".`,
          ),
          approverRoles: Array.isArray(node.config.approverRoles)
            ? node.config.approverRoles
            : ["ADMIN", "MEMBER"],
        },
      };
    }

    case "n8n": {
      const required = node.config.required === true;
      const n8nRes = await executeN8nAgent({
        prompt: String(resolvedConfig.prompt ?? evalCtx.input.topic ?? node.label),
        agentId: String(resolvedConfig.agentType ?? "workflow-node"),
        model: typeof resolvedConfig.model === "string" ? resolvedConfig.model : undefined,
        userId,
        organizationId,
      });

      if (n8nRes.isFallback && required) {
        throw new Error("Required n8n integration is unavailable.");
      }

      return {
        output: {
          engine: n8nRes.engine ?? "nexus-internal",
          isFallback: Boolean(n8nRes.isFallback),
          n8nSkipped: Boolean(n8nRes.isFallback),
          output: n8nRes.output,
          summary: n8nRes.output,
        },
      };
    }

    case "webhook":
    case "action":
    case "transform":
    default: {
      if (node.kind === "webhook" || node.config.actionType === "http") {
        const rawUrl = String(resolvedConfig.webhookUrl ?? "").trim();
        if (!rawUrl) {
          throw new Error(`HTTP/Webhook node "${node.label}" requires webhookUrl.`);
        }
        const safeUrl = validateExternalUrl(rawUrl);
        if (!safeUrl) {
          throw new Error(`Rejected unsafe or invalid webhook URL on "${node.label}".`);
        }
        await assertSafeOutboundUrl(safeUrl.url);
        const method = String(resolvedConfig.method ?? "POST").toUpperCase();
        if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) {
          throw new Error(`Unsupported HTTP method "${method}" on "${node.label}".`);
        }
        const res = await fetch(safeUrl.url, {
          method,
          headers: { "Content-Type": "application/json" },
          redirect: "error",
          ...(method !== "GET"
            ? { body: JSON.stringify(resolvedConfig.inputMapping ?? evalCtx) }
            : {}),
          signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        });
        const text = await res.text();
        if (!res.ok) {
          throw new Error(`Webhook returned HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return {
          output: {
            url: safeUrl.url,
            status: res.status,
            response: text.slice(0, 4000),
          },
        };
      }

      const templated =
        resolvedConfig.outputTemplate !== undefined
          ? resolvedConfig.outputTemplate
          : resolvedConfig.inputMapping !== undefined
            ? resolvedConfig.inputMapping
            : {
                completed: true,
                label: node.label,
                upstream: evalCtx.nodes,
              };

      return {
        output:
          templated && typeof templated === "object" && !Array.isArray(templated)
            ? (templated as Record<string, unknown>)
            : { value: templated },
      };
    }
  }
}

async function executeNodeWithPolicies(params: {
  executionId: string;
  node: DagNode;
  triggerType: string;
  userId: string;
  organizationId: string;
  workflowInputSchema?: WorkflowFieldSchema | null;
  evalCtx: ExecutionEvalContext;
  signal: AbortSignal;
}): Promise<{
  status: "COMPLETED" | "FAILED" | "WAITING_APPROVAL" | "CANCELLED";
  attempts: number;
  output: Record<string, unknown>;
  error?: string;
  tokensUsed: number;
  costUsd: number;
  durationMs: number;
}> {
  const { executionId, node, signal } = params;
  const maxRetries = Math.min(Math.max(Number(node.config.retryCount ?? 0), 0), 5);
  const backoffBase = Math.max(Number(node.config.retryBackoffMs ?? 150), 25);
  const timeoutMs = Math.min(Math.max(Number(node.config.timeoutMs ?? 30_000), 100), 120_000);
  const onError = (node.config.onError ?? "fail") as "fail" | "continue" | "fallback";

  const nodeStarted = Date.now();
  await prisma.workflowNodeExecution.update({
    where: { executionId_nodeId: { executionId, nodeId: node.id } },
    data: { status: "RUNNING", startedAt: new Date(), input: params.evalCtx.input as never },
  });
  await appendLog(executionId, "INFO", "node.started", `Started ${node.kind} node "${node.label}".`, node.id);

  let lastError = "";
  let attempts = 0;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    attempts = attempt;
    if (signal.aborted) {
      return {
        status: "CANCELLED",
        attempts,
        output: {},
        error: "Cancelled",
        tokensUsed: 0,
        costUsd: 0,
        durationMs: Date.now() - nodeStarted,
      };
    }

    const attemptAbort = new AbortController();
    const onParentAbort = () => attemptAbort.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        executeSingleNode({ ...params, workflowExecutionId: executionId, signal: attemptAbort.signal }),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            attemptAbort.abort();
            reject(new NodeTimeoutError(timeoutMs));
          }, timeoutMs);
        }),
      ]);

      if (res.pausedForApproval) {
        const dur = Date.now() - nodeStarted;
        await prisma.workflowNodeExecution.update({
          where: { executionId_nodeId: { executionId, nodeId: node.id } },
          data: {
            status: "WAITING_APPROVAL",
            attempts,
            output: res.output as never,
            durationMs: dur,
          },
        });
        await appendLog(
          executionId,
          "INFO",
          "node.waiting_approval",
          `Paused at approval node "${node.label}".`,
          node.id,
        );
        return {
          status: "WAITING_APPROVAL",
          attempts,
          output: res.output,
          tokensUsed: 0,
          costUsd: 0,
          durationMs: dur,
        };
      }

      const dur = Date.now() - nodeStarted;
      await prisma.workflowNodeExecution.update({
        where: { executionId_nodeId: { executionId, nodeId: node.id } },
        data: {
          status: "COMPLETED",
          attempts,
          output: res.output as never,
          tokensUsed: res.tokensUsed ?? 0,
          costUsd: res.costUsd ?? 0,
          durationMs: dur,
          completedAt: new Date(),
        },
      });
      await appendLog(
        executionId,
        "INFO",
        "node.completed",
        `Completed "${node.label}" in ${dur}ms (attempt ${attempts}).`,
        node.id,
      );

      return {
        status: "COMPLETED",
        attempts,
        output: res.output,
        tokensUsed: res.tokensUsed ?? 0,
        costUsd: res.costUsd ?? 0,
        durationMs: dur,
      };
    } catch (err) {
      if (err instanceof ExecutionCancelledError || signal.aborted) {
        return {
          status: "CANCELLED",
          attempts,
          output: {},
          error: "Cancelled",
          tokensUsed: 0,
          costUsd: 0,
          durationMs: Date.now() - nodeStarted,
        };
      }
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt <= maxRetries) {
        const expDelay = Math.min(30_000, backoffBase * 2 ** (attempt - 1));
        const jitter = Math.floor(Math.random() * Math.min(250, Math.max(25, expDelay * 0.1)));
        const delayMs = expDelay + jitter;
        await appendLog(
          executionId,
          "WARN",
          "node.retrying",
          `Attempt ${attempt} failed for "${node.label}": ${lastError}. Retrying in ${delayMs}ms.`,
          node.id,
        );
        await sleepWithSignal(delayMs, signal).catch(() => {});
      }
    } finally {
      if (timer) clearTimeout(timer);
      signal.removeEventListener("abort", onParentAbort);
    }
  }

  const dur = Date.now() - nodeStarted;
  if (onError === "fallback" && node.config.fallbackOutput !== undefined) {
    const fb =
      typeof node.config.fallbackOutput === "object" && node.config.fallbackOutput !== null
        ? (node.config.fallbackOutput as Record<string, unknown>)
        : { value: node.config.fallbackOutput };
    const output = { ...fb, fallbackUsed: true, originalError: lastError };
    await prisma.workflowNodeExecution.update({
      where: { executionId_nodeId: { executionId, nodeId: node.id } },
      data: {
        status: "COMPLETED",
        attempts,
        output: output as never,
        error: lastError,
        durationMs: dur,
        completedAt: new Date(),
      },
    });
    await appendLog(
      executionId,
      "WARN",
      "node.fallback",
      `Node "${node.label}" failed (${lastError}); applied fallback output.`,
      node.id,
    );
    return { status: "COMPLETED", attempts, output, tokensUsed: 0, costUsd: 0, durationMs: dur };
  }

  await prisma.workflowNodeExecution.update({
    where: { executionId_nodeId: { executionId, nodeId: node.id } },
    data: {
      status: "FAILED",
      attempts,
      error: lastError,
      durationMs: dur,
      completedAt: new Date(),
    },
  });
  await appendLog(
    executionId,
    "ERROR",
    "node.failed",
    `Node "${node.label}" failed after ${attempts} attempt(s): ${lastError}`,
    node.id,
  );

  return {
    status: "FAILED",
    attempts,
    output: { error: lastError },
    error: lastError,
    tokensUsed: 0,
    costUsd: 0,
    durationMs: dur,
  };
}

async function runExecutionWaves(executionId: string) {
  const exec = await prisma.workflowExecution.findUnique({
    where: { id: executionId },
    include: {
      workflow: true,
      nodeExecutions: true,
    },
  });
  if (!exec) return;

  const nodes = normalizeDagNodes(exec.workflow.nodes);
  const edges = normalizeDagEdges(exec.workflow.edges);
  const dag = validateWorkflowDag(nodes, edges);
  if (!dag.valid) {
    await prisma.workflowExecution.update({
      where: { id: executionId },
      data: { status: "FAILED", error: dag.errors.join(" "), completedAt: new Date() },
    });
    return;
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const incomingEdges = new Map<string, DagEdge[]>();
  for (const n of nodes) incomingEdges.set(n.id, []);
  for (const e of edges) incomingEdges.get(e.target)?.push(e);

  const nodeStatuses = new Map<string, string>();
  const evalCtx: ExecutionEvalContext = {
    input: normalizeJsonObject(exec.input),
    nodes: {},
  };

  let totalTokens = exec.tokensUsed;
  let totalCost = exec.costUsd;

  for (const ne of exec.nodeExecutions) {
    nodeStatuses.set(ne.nodeId, ne.status);
    if (ne.output && typeof ne.output === "object" && !Array.isArray(ne.output)) {
      evalCtx.nodes[ne.nodeId] = ne.output as Record<string, unknown>;
    }
  }

  const controller = new AbortController();
  activeControllers.set(executionId, controller);
  const runStart = exec.startedAt.getTime();
  const maxConcurrency = Math.max(
    1,
    Math.min(Number(normalizeJsonObject(exec.workflow.settings).maxConcurrency ?? 4), 8),
  );

  try {
    let pausedNodeId: string | null = null;
    let manualPaused = false;
    let fatalError: string | null = null;
    let cancelled = false;

    for (let waveIdx = 0; waveIdx < dag.waves.length; waveIdx++) {
      const freshState = await prisma.workflowExecution.findUnique({
        where: { id: executionId },
        select: { cancelRequested: true, status: true, metadata: true },
      });
      if (!freshState) {
        cancelled = true;
        break;
      }
      if (freshState.status === "PAUSED_APPROVAL" && normalizeJsonObject(freshState.metadata).manualPause === true) {
        manualPaused = true;
        break;
      }
      if (freshState.cancelRequested || freshState.status === "CANCELLED" || controller.signal.aborted) {
        cancelled = true;
        break;
      }

      const waveNodeIds = dag.waves[waveIdx];
      const runnableNodes: DagNode[] = [];

      for (const nodeId of waveNodeIds) {
        const currentStatus = nodeStatuses.get(nodeId) ?? "PENDING";
        if (currentStatus !== "PENDING") continue;

        const inc = incomingEdges.get(nodeId) ?? [];
        if (inc.length > 0) {
          const anyActive = inc.some((edge) => isEdgeActive(edge, nodeById, nodeStatuses, evalCtx));
          if (!anyActive) {
            nodeStatuses.set(nodeId, "SKIPPED");
            await prisma.workflowNodeExecution.update({
              where: { executionId_nodeId: { executionId, nodeId } },
              data: { status: "SKIPPED", completedAt: new Date() },
            });
            await appendLog(
              executionId,
              "INFO",
              "node.skipped",
              `Skipped "${nodeById.get(nodeId)?.label ?? nodeId}" because branch condition or upstream dependencies did not activate.`,
              nodeId,
            );
            continue;
          }
        }

        const nodeDef = nodeById.get(nodeId);
        if (nodeDef) runnableNodes.push(nodeDef);
      }

      if (runnableNodes.length === 0) continue;

      await appendLog(
        executionId,
        "INFO",
        "wave.started",
        `Executing wave ${waveIdx + 1}/${dag.waves.length} with ${runnableNodes.length} node(s) (${runnableNodes.map((n) => n.id).join(", ")}).`,
      );

      // Run wave nodes in parallel with bounded concurrency
      for (let i = 0; i < runnableNodes.length; i += maxConcurrency) {
        const batch = runnableNodes.slice(i, i + maxConcurrency);
        const results = await Promise.all(
          batch.map((node) =>
            executeNodeWithPolicies({
              executionId,
              node,
              triggerType: exec.triggerType,
              userId: exec.triggeredById,
              organizationId: exec.organizationId,
              workflowInputSchema: exec.workflow.inputSchema as WorkflowFieldSchema | null,
              evalCtx: { input: evalCtx.input, nodes: { ...evalCtx.nodes } },
              signal: controller.signal,
            }).then((res) => ({ node, res })),
          ),
        );

        for (const { node, res } of results) {
          nodeStatuses.set(node.id, res.status);
          totalTokens += res.tokensUsed;
          totalCost += res.costUsd;

          if (res.status === "COMPLETED") {
            evalCtx.nodes[node.id] = res.output;
          } else if (res.status === "WAITING_APPROVAL") {
            evalCtx.nodes[node.id] = res.output;
            pausedNodeId = node.id;
          } else if (res.status === "CANCELLED") {
            cancelled = true;
          } else if (res.status === "FAILED") {
            evalCtx.nodes[node.id] = res.output;
            if ((node.config.onError ?? "fail") === "fail") {
              fatalError = res.error ?? `Node "${node.label}" failed.`;
            }
          }
        }

        if (cancelled || pausedNodeId || fatalError) break;
      }

      if (cancelled || pausedNodeId || fatalError) break;
    }

    const completedNodes = Array.from(nodeStatuses.values()).filter((s) => s === "COMPLETED").length;
    const failedNodes = Array.from(nodeStatuses.values()).filter((s) => s === "FAILED").length;
    const skippedNodes = Array.from(nodeStatuses.values()).filter((s) => s === "SKIPPED").length;
    const durationMs = Date.now() - runStart;

    if (manualPaused) {
      await prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: "PAUSED_APPROVAL",
          completedNodes,
          failedNodes,
          skippedNodes,
          tokensUsed: totalTokens,
          costUsd: Number(totalCost.toFixed(6)),
          durationMs,
        },
      });
      return;
    }

    if (cancelled) {
      await prisma.workflowNodeExecution.updateMany({
        where: { executionId, status: { in: ["PENDING", "RUNNING", "WAITING_APPROVAL"] } },
        data: { status: "CANCELLED", completedAt: new Date() },
      });
      await prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: "CANCELLED",
          completedNodes,
          failedNodes,
          skippedNodes,
          tokensUsed: totalTokens,
          costUsd: Number(totalCost.toFixed(6)),
          durationMs,
          completedAt: new Date(),
        },
      });
      await appendLog(executionId, "WARN", "execution.cancelled", "Workflow execution cancelled.");
      return;
    }

    if (pausedNodeId) {
      await prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: "PAUSED_APPROVAL",
          pausedNodeId,
          completedNodes,
          failedNodes,
          skippedNodes,
          tokensUsed: totalTokens,
          costUsd: Number(totalCost.toFixed(6)),
          durationMs,
        },
      });
      return;
    }

    if (fatalError) {
      await prisma.workflowNodeExecution.updateMany({
        where: { executionId, status: "PENDING" },
        data: { status: "CANCELLED", completedAt: new Date() },
      });
      await prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
          status: "FAILED",
          error: fatalError,
          completedNodes,
          failedNodes,
          skippedNodes,
          tokensUsed: totalTokens,
          costUsd: Number(totalCost.toFixed(6)),
          durationMs,
          output: { nodes: evalCtx.nodes } as never,
          completedAt: new Date(),
        },
      });
      await appendLog(executionId, "ERROR", "execution.failed", fatalError);
      await notifyWorkflowOutcome({
        executionId,
        workflowId: exec.workflowId,
        workflowName: exec.workflow.name,
        organizationId: exec.organizationId,
        userId: exec.triggeredById,
        status: "FAILED",
        durationMs,
        completedNodes,
        totalNodes: nodes.length,
        error: fatalError,
      }).catch(() => {});
      return;
    }

    // Determine final output from last completed topological node
    const lastCompletedId = [...dag.topologicalOrder]
      .reverse()
      .find((id) => nodeStatuses.get(id) === "COMPLETED");
    const primaryOutput = lastCompletedId ? evalCtx.nodes[lastCompletedId] : {};

    // Validate workflow outputSchema if configured
    if (exec.workflow.outputSchema) {
      const schemaCheck = validateAgainstSchema(
        primaryOutput,
        exec.workflow.outputSchema as WorkflowFieldSchema,
        "output",
      );
      if (!schemaCheck.valid) {
        const msg = `Workflow output schema validation failed: ${schemaCheck.errors.join(" ")}`;
        await prisma.workflowExecution.update({
          where: { id: executionId },
          data: {
            status: "FAILED",
            error: msg,
            output: { primary: primaryOutput, nodes: evalCtx.nodes } as never,
            completedNodes,
            failedNodes,
            skippedNodes,
            tokensUsed: totalTokens,
            costUsd: Number(totalCost.toFixed(6)),
            durationMs,
            completedAt: new Date(),
          },
        });
        await appendLog(executionId, "ERROR", "execution.schema_failed", msg);
        await notifyWorkflowOutcome({
          executionId,
          workflowId: exec.workflowId,
          workflowName: exec.workflow.name,
          organizationId: exec.organizationId,
          userId: exec.triggeredById,
          status: "FAILED",
          durationMs,
          completedNodes,
          totalNodes: nodes.length,
          error: msg,
        }).catch(() => {});
        return;
      }
    }

    await prisma.workflowExecution.update({
      where: { id: executionId },
      data: {
        status: "COMPLETED",
        output: { result: primaryOutput, nodes: evalCtx.nodes } as never,
        completedNodes,
        failedNodes,
        skippedNodes,
        tokensUsed: totalTokens,
        costUsd: Number(totalCost.toFixed(6)),
        durationMs,
        completedAt: new Date(),
      },
    });
    await appendLog(
      executionId,
      "INFO",
      "execution.completed",
      `Workflow completed (${completedNodes}/${nodes.length} nodes completed, ${skippedNodes} skipped) in ${durationMs}ms.`,
    );
    await notifyWorkflowOutcome({
      executionId,
      workflowId: exec.workflowId,
      workflowName: exec.workflow.name,
      organizationId: exec.organizationId,
      userId: exec.triggeredById,
      status: "COMPLETED",
      durationMs,
      completedNodes,
      totalNodes: nodes.length,
    }).catch(() => {});
  } finally {
    activeControllers.delete(executionId);
  }
}

export async function startWorkflowExecution(params: {
  workflowId: string;
  organizationId: string;
  userId: string;
  input?: Record<string, unknown>;
  triggerType?: string;
  wait?: boolean;
  idempotencyKey?: string;
  preventDuplicateActive?: boolean;
}) {
  const workflow = await prisma.workflow.findFirst({
    where: { id: params.workflowId, organizationId: params.organizationId },
  });
  if (!workflow) {
    throw new Error("Workflow not found.");
  }

  const cleanIdempotencyKey = params.idempotencyKey?.trim() || undefined;
  const lockKey = cleanIdempotencyKey
    ? `wf:idem:${params.organizationId}:${params.workflowId}:${cleanIdempotencyKey}`
    : `wf:active:${params.organizationId}:${params.workflowId}`;

  const lockAcquired = await acquireRedisLock(lockKey, params.userId, 15);
  if (lockAcquired) {
    // Lock acquired (or Redis unavailable, falling back to DB check below)
  }
    if (cleanIdempotencyKey) {
      const recentCandidates = await prisma.workflowExecution.findMany({
        where: {
          workflowId: workflow.id,
          organizationId: params.organizationId,
          startedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        orderBy: { startedAt: "desc" },
        take: 25,
        select: { id: true, metadata: true },
      });
      const existing = recentCandidates.find(
        (c) => normalizeJsonObject(c.metadata).idempotencyKey === cleanIdempotencyKey,
      );
      if (existing) {
        return getWorkflowExecutionDetail(existing.id, params.organizationId);
      }
    }

    if (params.preventDuplicateActive) {
      const activeExisting = await prisma.workflowExecution.findFirst({
        where: {
          workflowId: workflow.id,
          organizationId: params.organizationId,
          status: { in: ["PENDING", "RUNNING"] },
        },
        orderBy: { startedAt: "desc" },
        select: { id: true },
      });
      if (activeExisting) {
        return getWorkflowExecutionDetail(activeExisting.id, params.organizationId);
      }
    }

    const nodes = normalizeDagNodes(workflow.nodes);
    const edges = normalizeDagEdges(workflow.edges);
    const dag = validateWorkflowDag(nodes, edges);
    if (!dag.valid) {
      throw new Error(dag.errors.join(" "));
    }

    const inputPayload = params.input ?? {};
    const inputCheck = validateAgainstSchema(
      inputPayload,
      workflow.inputSchema as WorkflowFieldSchema | null,
      "input",
    );
    if (!inputCheck.valid) {
      throw new Error(`Input validation failed: ${inputCheck.errors.join(" ")}`);
    }

    const waveMap = new Map<string, number>();
    dag.waves.forEach((ids, waveIdx) => ids.forEach((id) => waveMap.set(id, waveIdx)));

    const execution = await prisma.workflowExecution.create({
      data: {
        workflowId: workflow.id,
        workflowVersion: workflow.version,
        organizationId: params.organizationId,
        triggeredById: params.userId,
        triggerType: params.triggerType ?? "manual",
        status: "RUNNING",
        input: inputPayload as never,
        totalNodes: nodes.length,
        metadata: (cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : undefined) as never,
        nodeExecutions: {
          create: nodes.map((n) => ({
            nodeId: n.id,
            nodeKind: n.kind,
            label: n.label,
            wave: waveMap.get(n.id) ?? 0,
            status: "PENDING",
          })),
        },
        logs: {
          create: {
            level: "INFO",
            event: "execution.started",
            message: `Started workflow "${workflow.name}" (v${workflow.version}) via ${params.triggerType ?? "manual"} trigger.`,
          },
        },
      },
    });

    if (params.wait === false) {
      void runExecutionWaves(execution.id).catch((err) => {
        console.error("[workflow-engine async]", err);
      });
      return getWorkflowExecutionDetail(execution.id, params.organizationId);
    }

  await runExecutionWaves(execution.id);
  return getWorkflowExecutionDetail(execution.id, params.organizationId);
}

export async function getWorkflowExecutionDetail(executionId: string, organizationId: string) {
  return prisma.workflowExecution.findFirst({
    where: { id: executionId, organizationId },
    include: {
      workflow: {
        select: { id: true, name: true, description: true, version: true, nodes: true, edges: true },
      },
      triggeredBy: { select: { id: true, name: true, email: true } },
      nodeExecutions: { orderBy: [{ wave: "asc" }, { id: "asc" }] },
      logs: { orderBy: { createdAt: "asc" } },
    },
  });
}

export async function cancelWorkflowExecution(executionId: string, organizationId: string) {
  const exec = await prisma.workflowExecution.findFirst({
    where: { id: executionId, organizationId },
  });
  if (!exec) return null;

  if (exec.status === "COMPLETED" || exec.status === "FAILED" || exec.status === "CANCELLED") {
    return getWorkflowExecutionDetail(executionId, organizationId);
  }

  await prisma.workflowExecution.update({
    where: { id: executionId },
    data: {
      cancelRequested: true,
      status: "CANCELLED",
      completedAt: new Date(),
      durationMs: Date.now() - exec.startedAt.getTime(),
    },
  });
  await prisma.workflowNodeExecution.updateMany({
    where: { executionId, status: { in: ["PENDING", "RUNNING", "WAITING_APPROVAL"] } },
    data: { status: "CANCELLED", completedAt: new Date() },
  });
  await appendLog(executionId, "WARN", "execution.cancelled", "Execution cancelled by operator.");

  activeControllers.get(executionId)?.abort();
  return getWorkflowExecutionDetail(executionId, organizationId);
}

export async function approveWorkflowExecution(params: {
  executionId: string;
  organizationId: string;
  userId: string;
  decision: "approve" | "reject";
  note?: string;
  wait?: boolean;
}) {
  const exec = await prisma.workflowExecution.findFirst({
    where: { id: params.executionId, organizationId: params.organizationId },
    include: { nodeExecutions: true },
  });
  if (!exec) return null;
  if (exec.status !== "PAUSED_APPROVAL" || !exec.pausedNodeId) {
    throw new Error(`Execution is not waiting for approval (current status: ${exec.status}).`);
  }

  const pausedNode = exec.nodeExecutions.find((n) => n.nodeId === exec.pausedNodeId);
  if (!pausedNode) {
    throw new Error("Paused approval node not found.");
  }

  if (params.decision === "reject") {
    await prisma.workflowNodeExecution.update({
      where: { id: pausedNode.id },
      data: {
        status: "CANCELLED",
        approvalNote: params.note ?? "Rejected by reviewer",
        approvedById: params.userId,
        approvedAt: new Date(),
        completedAt: new Date(),
      },
    });
    await prisma.workflowNodeExecution.updateMany({
      where: { executionId: exec.id, status: "PENDING" },
      data: { status: "CANCELLED", completedAt: new Date() },
    });
    await prisma.workflowExecution.update({
      where: { id: exec.id },
      data: {
        status: "CANCELLED",
        pausedNodeId: null,
        error: params.note ? `Rejected: ${params.note}` : "Rejected at approval gate.",
        completedAt: new Date(),
        durationMs: Date.now() - exec.startedAt.getTime(),
      },
    });
    await appendLog(
      exec.id,
      "WARN",
      "execution.rejected",
      `Approval rejected at "${pausedNode.label}"${params.note ? `: ${params.note}` : "."}`,
      pausedNode.nodeId,
    );
    return getWorkflowExecutionDetail(exec.id, params.organizationId);
  }

  await prisma.workflowNodeExecution.update({
    where: { id: pausedNode.id },
    data: {
      status: "COMPLETED",
      approvalNote: params.note ?? "Approved",
      approvedById: params.userId,
      approvedAt: new Date(),
      completedAt: new Date(),
      output: {
        ...normalizeJsonObject(pausedNode.output),
        approved: true,
        approvedById: params.userId,
        approvalNote: params.note ?? null,
      } as never,
    },
  });
  await prisma.workflowExecution.update({
    where: { id: exec.id },
    data: { status: "RUNNING", pausedNodeId: null },
  });
  await appendLog(
    exec.id,
    "INFO",
    "execution.approved",
    `Approval granted at "${pausedNode.label}". Resuming pipeline.`,
    pausedNode.nodeId,
  );

  if (params.wait === false) {
    void runExecutionWaves(exec.id).catch((err) => {
      console.error("[workflow-engine approve resume]", err);
    });
    return getWorkflowExecutionDetail(exec.id, params.organizationId);
  }

  await runExecutionWaves(exec.id);
  return getWorkflowExecutionDetail(exec.id, params.organizationId);
}

export async function retryWorkflowExecution(
  executionId: string,
  organizationId: string,
  wait = true,
) {
  const exec = await prisma.workflowExecution.findFirst({
    where: { id: executionId, organizationId },
  });
  if (!exec) return null;

  await prisma.workflowNodeExecution.updateMany({
    where: {
      executionId,
      status: { in: ["FAILED", "CANCELLED"] },
    },
    data: {
      status: "PENDING",
      error: null,
      completedAt: null,
    },
  });

  await prisma.workflowExecution.update({
    where: { id: executionId },
    data: {
      status: "RUNNING",
      error: null,
      cancelRequested: false,
      completedAt: null,
    },
  });
  await appendLog(executionId, "INFO", "execution.retried", "Retrying failed/cancelled nodes.");

  if (!wait) {
    void runExecutionWaves(executionId).catch((err) => {
      console.error("[workflow-engine retry]", err);
    });
    return getWorkflowExecutionDetail(executionId, organizationId);
  }

  await runExecutionWaves(executionId);
  return getWorkflowExecutionDetail(executionId, organizationId);
}

export async function pauseWorkflowExecution(executionId: string, organizationId: string) {
  const exec = await prisma.workflowExecution.findFirst({
    where: { id: executionId, organizationId },
  });
  if (!exec) return null;
  if (exec.status !== "RUNNING" && exec.status !== "PENDING") {
    throw new Error(`Cannot pause execution in status ${exec.status}.`);
  }

  const nextMeta = { ...normalizeJsonObject(exec.metadata), manualPause: true };
  await prisma.workflowExecution.update({
    where: { id: executionId },
    data: {
      status: "PAUSED_APPROVAL",
      metadata: nextMeta as never,
    },
  });
  await appendLog(executionId, "INFO", "execution.paused", "Execution paused by operator.");
  activeControllers.get(executionId)?.abort();
  return getWorkflowExecutionDetail(executionId, organizationId);
}

export async function resumeWorkflowExecution(
  executionId: string,
  organizationId: string,
  wait = true,
) {
  const exec = await prisma.workflowExecution.findFirst({
    where: { id: executionId, organizationId },
  });
  if (!exec) return null;
  if (exec.status !== "PAUSED_APPROVAL" && exec.status !== "RUNNING") {
    throw new Error(`Cannot resume execution in status ${exec.status}.`);
  }

  const nextMeta = { ...normalizeJsonObject(exec.metadata), manualPause: false };
  await prisma.workflowNodeExecution.updateMany({
    where: { executionId, status: "RUNNING" },
    data: { status: "PENDING" },
  });
  await prisma.workflowExecution.update({
    where: { id: executionId },
    data: {
      status: "RUNNING",
      cancelRequested: false,
      metadata: nextMeta as never,
    },
  });
  await appendLog(executionId, "INFO", "execution.resumed", "Resuming workflow execution from persisted state.");

  if (!wait) {
    void runExecutionWaves(executionId).catch((err) => {
      console.error("[workflow-engine resume]", err);
    });
    return getWorkflowExecutionDetail(executionId, organizationId);
  }

  await runExecutionWaves(executionId);
  return getWorkflowExecutionDetail(executionId, organizationId);
}

export async function recoverInterruptedWorkflowExecutions(options?: {
  organizationId?: string;
  staleAfterMs?: number;
  resume?: boolean;
  wait?: boolean;
}) {
  const staleAfterMs = options?.staleAfterMs ?? 5 * 60_000;
  const cutoff = new Date(Date.now() - staleAfterMs);

  const candidates = await prisma.workflowExecution.findMany({
    where: {
      status: { in: ["RUNNING", "PENDING"] },
      startedAt: { lte: cutoff },
      ...(options?.organizationId ? { organizationId: options.organizationId } : {}),
    },
    select: { id: true, organizationId: true },
    take: 25,
  });

  const recoveredIds: string[] = [];
  for (const c of candidates) {
    if (activeControllers.has(c.id)) continue;

    await prisma.workflowNodeExecution.updateMany({
      where: { executionId: c.id, status: "RUNNING" },
      data: { status: "PENDING", error: "Interrupted by worker restart; reset for safe recovery." },
    });
    await appendLog(
      c.id,
      "WARN",
      "execution.recovered",
      "Recovered interrupted workflow execution after worker restart.",
    );
    recoveredIds.push(c.id);

    if (options?.resume) {
      if (options.wait) {
        await runExecutionWaves(c.id);
      } else {
        void runExecutionWaves(c.id).catch((err) => {
          console.error("[workflow-engine recovery]", err);
        });
      }
    }
  }

  return { checked: candidates.length, recoveredIds };
}

export async function cleanupAbandonedWorkflowExecutions(options?: {
  organizationId?: string;
  abandonedAfterMs?: number;
}) {
  const abandonedAfterMs = options?.abandonedAfterMs ?? 60 * 60_000;
  const cutoff = new Date(Date.now() - abandonedAfterMs);

  const abandoned = await prisma.workflowExecution.findMany({
    where: {
      status: { in: ["RUNNING", "PENDING"] },
      startedAt: { lte: cutoff },
      ...(options?.organizationId ? { organizationId: options.organizationId } : {}),
    },
    select: { id: true, startedAt: true },
    take: 50,
  });

  let cleaned = 0;
  for (const exec of abandoned) {
    if (activeControllers.has(exec.id)) continue;
    await prisma.workflowNodeExecution.updateMany({
      where: { executionId: exec.id, status: { in: ["PENDING", "RUNNING"] } },
      data: {
        status: "FAILED",
        error: "Execution abandoned after exceeding maximum lifetime.",
        completedAt: new Date(),
      },
    });
    await prisma.workflowExecution.update({
      where: { id: exec.id },
      data: {
        status: "FAILED",
        error: "Execution marked abandoned during cleanup sweep.",
        completedAt: new Date(),
        durationMs: Date.now() - exec.startedAt.getTime(),
      },
    });
    await appendLog(
      exec.id,
      "ERROR",
      "execution.abandoned",
      "Abandoned workflow execution cleaned up.",
    );
    cleaned++;
  }

  return { checked: abandoned.length, cleaned };
}

export async function getWorkflowQueueHealth(organizationId?: string) {
  const orgFilter = organizationId ? { organizationId } : {};
  const staleCutoff = new Date(Date.now() - 5 * 60_000);

  const [runningCount, pendingCount, pausedCount, staleCount, redis] = await Promise.all([
    prisma.workflowExecution.count({ where: { ...orgFilter, status: "RUNNING" } }),
    prisma.workflowExecution.count({ where: { ...orgFilter, status: "PENDING" } }),
    prisma.workflowExecution.count({ where: { ...orgFilter, status: "PAUSED_APPROVAL" } }),
    prisma.workflowExecution.count({
      where: { ...orgFilter, status: { in: ["RUNNING", "PENDING"] }, startedAt: { lte: staleCutoff } },
    }),
    pingRedis().catch(() => ({ ok: false, configured: false, latencyMs: null })),
  ]);

  return {
    activeInMemoryWorkers: activeControllers.size,
    runningExecutions: runningCount,
    pendingExecutions: pendingCount,
    pausedExecutions: pausedCount,
    staleExecutions: staleCount,
    redis,
  };
}
