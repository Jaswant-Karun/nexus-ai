import type { NextRequest } from "next/server";

interface Bucket {
  timestamps: number[];
}

const _buckets = new Map<string, Bucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;
  const bucket = _buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    _buckets.set(key, bucket);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  bucket.timestamps.push(now);
  _buckets.set(key, bucket);

  if (_buckets.size > 10_000) {
    for (const [k, b] of _buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) _buckets.delete(k);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function clearRateLimit(key?: string): void {
  if (key) _buckets.delete(key);
  else _buckets.clear();
}

export function getClientContext(req?: NextRequest): { ipAddress: string; userAgent: string } {
  if (!req) return { ipAddress: "unknown", userAgent: "unknown" };
  const forwarded = req.headers.get("x-forwarded-for");
  const ipAddress =
    forwarded?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";
  const userAgent = req.headers.get("user-agent") || "unknown";
  return { ipAddress, userAgent };
}
