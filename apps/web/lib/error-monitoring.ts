import crypto from "node:crypto";

export interface ErrorCaptureContext {
  source: string;
  requestId?: string;
  userId?: string;
  orgId?: string;
  route?: string;
  extra?: Record<string, unknown>;
}

interface ParsedSentryDsn {
  storeUrl: string;
  publicKey: string;
}

function parseSentryDsn(dsn: string): ParsedSentryDsn | null {
  try {
    const parsed = new URL(dsn.trim());
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+/, "");
    if (!publicKey || !projectId) return null;
    const storeUrl = `${parsed.protocol}//${parsed.host}/api/${projectId}/store/`;
    return { storeUrl, publicKey };
  } catch {
    return null;
  }
}

function scrubSensitive(value: unknown): unknown {
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
      .replace(/nx_(?:live|test|rt)_[A-Za-z0-9_-]+/g, "[REDACTED_TOKEN]")
      .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, "postgresql://[REDACTED]@");
  }
  if (Array.isArray(value)) return value.map(scrubSensitive);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/password|secret|token|apiKey|api_key|authorization|cookie/i.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubSensitive(v);
      }
    }
    return out;
  }
  return value;
}

export async function captureServerError(
  err: unknown,
  context: ErrorCaptureContext,
): Promise<{ eventId: string; forwarded: boolean }> {
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;

  const logEntry = {
    timestamp: new Date().toISOString(),
    level: "ERROR",
    service: "nexus-web",
    event: "exception.captured",
    event_id: eventId,
    source: context.source,
    route: context.route,
    request_id: context.requestId,
    user_id: context.userId,
    org_id: context.orgId,
    message: scrubSensitive(message),
    extra: scrubSensitive(context.extra ?? {}),
  };

  console.error(JSON.stringify(logEntry));

  const dsn = (process.env.SENTRY_DSN ?? "").trim();
  const parsed = dsn ? parseSentryDsn(dsn) : null;
  let forwarded = false;

  if (parsed) {
    try {
      const payload = {
        event_id: eventId,
        timestamp: new Date().toISOString(),
        platform: "node",
        environment: process.env.NODE_ENV ?? "development",
        level: "error",
        tags: {
          source: context.source,
          ...(context.route ? { route: context.route } : {}),
        },
        user: context.userId ? { id: context.userId } : undefined,
        exception: {
          values: [
            {
              type: err instanceof Error ? err.name : "Error",
              value: String(scrubSensitive(message)),
              ...(stack ? { stacktrace: { frames: [{ filename: context.source, abs_path: String(scrubSensitive(stack)).slice(0, 1500) }] } } : {}),
            },
          ],
        },
        extra: scrubSensitive({ requestId: context.requestId, ...context.extra }),
      };

      const res = await fetch(parsed.storeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=nexus-web/1.0, sentry_key=${parsed.publicKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(2500),
      });
      forwarded = res.ok;
    } catch {
      forwarded = false;
    }
  }

  return { eventId, forwarded };
}
