import net from "node:net";
import tls from "node:tls";

export interface RedisClientConfig {
  host: string;
  port: number;
  password?: string;
  username?: string;
  db: number;
  useTls: boolean;
}

export function parseRedisUrl(rawUrl?: string): RedisClientConfig | null {
  const value = (rawUrl ?? process.env.REDIS_URL ?? "").trim();
  if (!value) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    return null;
  }
  const dbPath = parsed.pathname.replace(/^\/+/, "");
  const db = dbPath ? Number.parseInt(dbPath, 10) || 0 : 0;
  return {
    host: parsed.hostname || "127.0.0.1",
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db,
    useTls: parsed.protocol === "rediss:",
  };
}

function encodeCommand(args: Array<string | number>): string {
  let out = `*${args.length}\r\n`;
  for (const arg of args) {
    const str = String(arg);
    out += `$${Buffer.byteLength(str, "utf8")}\r\n${str}\r\n`;
  }
  return out;
}

function parseRespValues(buffer: string): Array<string | number | null | Error> {
  const results: Array<string | number | null | Error> = [];
  let cursor = 0;

  while (cursor < buffer.length) {
    const prefix = buffer[cursor];
    const eol = buffer.indexOf("\r\n", cursor);
    if (eol === -1) break;
    const line = buffer.slice(cursor + 1, eol);

    if (prefix === "+" || prefix === "-") {
      results.push(prefix === "-" ? new Error(line) : line);
      cursor = eol + 2;
    } else if (prefix === ":") {
      results.push(Number.parseInt(line, 10));
      cursor = eol + 2;
    } else if (prefix === "$") {
      const len = Number.parseInt(line, 10);
      if (len === -1) {
        results.push(null);
        cursor = eol + 2;
      } else {
        const start = eol + 2;
        const end = start + len;
        if (buffer.length < end + 2) break;
        results.push(buffer.slice(start, end));
        cursor = end + 2;
      }
    } else {
      break;
    }
  }
  return results;
}

export async function runRedisPipeline(
  commands: Array<Array<string | number>>,
  options?: { redisUrl?: string; timeoutMs?: number },
): Promise<Array<string | number | null>> {
  const cfg = parseRedisUrl(options?.redisUrl);
  if (!cfg) {
    throw new Error("REDIS_URL is not configured or invalid.");
  }

  const timeoutMs = options?.timeoutMs ?? 2500;
  const setupCmds: Array<Array<string | number>> = [];
  if (cfg.password) {
    if (cfg.username) setupCmds.push(["AUTH", cfg.username, cfg.password]);
    else setupCmds.push(["AUTH", cfg.password]);
  }
  if (cfg.db > 0) {
    setupCmds.push(["SELECT", cfg.db]);
  }

  const allCmds = [...setupCmds, ...commands];
  const expectedCount = allCmds.length;

  return new Promise((resolve, reject) => {
    let settled = false;
    let rawData = "";
    const socket = cfg.useTls
      ? tls.connect({
          host: cfg.host,
          port: cfg.port,
          servername: cfg.host,
          rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== "false",
        })
      : net.createConnection({ host: cfg.host, port: cfg.port });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(new Error(`Redis timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    const finish = (err?: Error, res?: Array<string | number | null>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.end();
      socket.destroy();
      if (err) reject(err);
      else resolve(res ?? []);
    };

    socket.on("error", (err) => finish(err));

    socket.on("connect", () => {
      const payload = allCmds.map(encodeCommand).join("");
      socket.write(payload);
    });

    socket.on("data", (chunk: Buffer) => {
      rawData += chunk.toString("utf8");
      const values = parseRespValues(rawData);
      if (values.length >= expectedCount) {
        const slice = values.slice(setupCmds.length, expectedCount);
        const firstErr = values.find((v): v is Error => v instanceof Error);
        if (firstErr) {
          finish(firstErr);
          return;
        }
        finish(undefined, slice as Array<string | number | null>);
      }
    });
  });
}

export async function pingRedis(redisUrl?: string): Promise<{ status: "ready" | "degraded" | "unconfigured"; latencyMs: number | null; error?: string }> {
  const cfg = parseRedisUrl(redisUrl);
  if (!cfg) {
    return { status: "unconfigured", latencyMs: null };
  }
  const start = Date.now();
  try {
    const [pong] = await runRedisPipeline([["PING"]], { redisUrl, timeoutMs: 2000 });
    return {
      status: String(pong).toUpperCase() === "PONG" ? "ready" : "degraded",
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return {
      status: "degraded",
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function incrementRedisRateWindow(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  redisUrl?: string;
}): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number; backend: "redis" }> {
  const results = await runRedisPipeline(
    [
      ["INCR", params.key],
      ["TTL", params.key],
    ],
    { redisUrl: params.redisUrl, timeoutMs: 1500 },
  );

  const count = Number(results[0] ?? 1);
  let ttl = Number(results[1] ?? -1);
  if (count === 1 || ttl < 0) {
    await runRedisPipeline([["EXPIRE", params.key, params.windowSeconds]], {
      redisUrl: params.redisUrl,
      timeoutMs: 1500,
    });
    ttl = params.windowSeconds;
  }

  const allowed = count <= params.limit;
  return {
    allowed,
    remaining: Math.max(0, params.limit - count),
    retryAfterSeconds: allowed ? 0 : Math.max(1, ttl),
    backend: "redis",
  };
}

export async function acquireRedisLock(
  lockKey: string,
  ownerId: string,
  ttlSeconds = 45,
  redisUrl?: string,
): Promise<boolean> {
  if (!parseRedisUrl(redisUrl)) return true;
  try {
    const [res] = await runRedisPipeline(
      [["SET", lockKey, ownerId, "NX", "EX", ttlSeconds]],
      { redisUrl, timeoutMs: 1500 },
    );
    return String(res).toUpperCase() === "OK";
  } catch {
    // Allow fallback to PostgreSQL row-level updateMany atomic claim if Redis is unreachable
    return true;
  }
}
