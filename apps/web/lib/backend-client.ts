import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { JWTPayload } from "@/lib/auth";
import { apiError } from "@/lib/api-response";

export type UpstreamServiceName = "core-api" | "ai-service" | "gateway";

export function getServiceUrls() {
  return {
    coreApi: (
      process.env.CORE_API_URL ??
      process.env.API_BASE_URL ??
      process.env.NEXT_PUBLIC_API_URL ??
      "http://127.0.0.1:8000"
    ).replace(/\/$/, ""),
    aiService: (process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/$/, ""),
    gateway: (
      process.env.GATEWAY_URL ??
      process.env.NEXT_PUBLIC_API_GATEWAY_URL ??
      "http://127.0.0.1:8080"
    ).replace(/\/$/, ""),
  };
}

export function resolveRequestId(req?: NextRequest): string {
  const incoming = req?.headers.get("x-request-id")?.trim();
  return incoming || crypto.randomUUID();
}

export function logBackendEvent(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown>,
) {
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    service: "nexus-web",
    event,
    ...fields,
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

function isTransientFetchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("econnrefused") ||
    msg.includes("fetch failed") ||
    msg.includes("connect") ||
    msg.includes("reset") ||
    msg.includes("timeout") ||
    msg.includes("abort")
  );
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return msg.includes("timeout") || msg.includes("abort");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface UpstreamProxyOptions {
  service: UpstreamServiceName;
  path: string;
  req: NextRequest;
  user?: JWTPayload | null;
  method?: string;
  body?: string | object | null;
  timeoutMs?: number;
  maxGetRetries?: number;
  requestId?: string;
}

export async function fetchUpstreamWithRetry(options: UpstreamProxyOptions): Promise<{
  response: Response;
  requestId: string;
  targetUrl: string;
  durationMs: number;
}> {
  const urls = getServiceUrls();
  const baseUrl =
    options.service === "core-api"
      ? urls.coreApi
      : options.service === "ai-service"
        ? urls.aiService
        : urls.gateway;

  const cleanPath = options.path.startsWith("/") ? options.path : `/${options.path}`;
  const targetUrl = `${baseUrl}${cleanPath}`;
  const requestId = options.requestId ?? resolveRequestId(options.req);
  const method = (options.method ?? options.req.method ?? "GET").toUpperCase();
  const canRetry = IDEMPOTENT_METHODS.has(method);
  const maxAttempts = canRetry ? (options.maxGetRetries ?? 2) + 1 : 1;
  const timeoutMs = options.timeoutMs ?? 30_000;

  const headers: Record<string, string> = {
    "X-Request-Id": requestId,
    Accept: options.req.headers.get("accept") ?? "text/event-stream, application/json, */*",
  };

  if (options.body !== undefined && options.body !== null) {
    headers["Content-Type"] = "application/json";
  }

  const incomingAuth = options.req.headers.get("authorization");
  const cookieToken = options.req.cookies.get("nexus_token")?.value;
  if (incomingAuth) {
    headers["Authorization"] = incomingAuth;
  } else if (cookieToken) {
    headers["Authorization"] = `Bearer ${cookieToken}`;
  }

  if (options.user) {
    headers["X-User-Id"] = options.user.sub;
    headers["X-Org-Id"] = options.user.orgId;
    headers["X-User-Role"] = options.user.role;
    headers["X-Auth-Type"] = options.user.authType ?? "jwt";
  }

  const bodyPayload =
    options.body === undefined || options.body === null
      ? undefined
      : typeof options.body === "string"
        ? options.body
        : JSON.stringify(options.body);

  const started = Date.now();
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(targetUrl, {
        method,
        headers,
        body: bodyPayload,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (canRetry && RETRYABLE_STATUSES.has(response.status) && attempt < maxAttempts) {
        await sleep(150 * 2 ** (attempt - 1));
        continue;
      }

      const durationMs = Date.now() - started;
      logBackendEvent(response.ok ? "info" : "warn", "upstream.response", {
        request_id: requestId,
        service: options.service,
        method,
        target_url: targetUrl,
        status_code: response.status,
        duration_ms: durationMs,
        attempt,
        user_id: options.user?.sub,
      });

      return { response, requestId, targetUrl, durationMs };
    } catch (err) {
      lastError = err;
      if (canRetry && isTransientFetchError(err) && attempt < maxAttempts) {
        await sleep(150 * 2 ** (attempt - 1));
        continue;
      }
      break;
    }
  }

  const durationMs = Date.now() - started;
  const msg = lastError instanceof Error ? lastError.message : String(lastError);
  logBackendEvent("error", "upstream.failure", {
    request_id: requestId,
    service: options.service,
    method,
    target_url: targetUrl,
    duration_ms: durationMs,
    error: msg,
    user_id: options.user?.sub,
  });

  throw Object.assign(new Error(msg), {
    requestId,
    targetUrl,
    isTimeout: isTimeoutError(lastError),
  });
}

export async function proxyToUpstream(options: UpstreamProxyOptions): Promise<NextResponse | Response> {
  const requestId = options.requestId ?? resolveRequestId(options.req);
  try {
    const { response } = await fetchUpstreamWithRetry({ ...options, requestId });
    const contentType = response.headers.get("content-type") ?? "";

    if (contentType.includes("text/event-stream") && response.body) {
      return new Response(response.body, {
        status: response.status,
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
          "X-Request-Id": requestId,
        },
      });
    }

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const errDetail =
        (data && typeof data === "object" && ("detail" in data || "error" in data)
          ? String((data as { detail?: unknown; error?: unknown }).detail ?? (data as { error?: unknown }).error)
          : response.statusText) || `Upstream HTTP ${response.status}`;
      return apiError(errDetail, response.status, undefined, {
        requestId,
        code: response.status === 503 ? "UPSTREAM_UNAVAILABLE" : "UPSTREAM_ERROR",
      });
    }

    if (data !== null) {
      return NextResponse.json(data, {
        status: response.status,
        headers: { "X-Request-Id": requestId },
      });
    }

    return apiError("Invalid JSON response from upstream service", 502, undefined, {
      requestId,
      code: "INVALID_UPSTREAM_RESPONSE",
    });
  } catch (err: unknown) {
    const timedOut = Boolean((err as { isTimeout?: boolean })?.isTimeout);
    const detail = err instanceof Error ? err.message : String(err);
    return apiError(
      timedOut ? `${options.service} timed out.` : `${options.service} is unavailable.`,
      timedOut ? 504 : 503,
      detail,
      {
        requestId,
        code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
      },
    );
  }
}
