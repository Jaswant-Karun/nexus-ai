export const cachePackageName = "@nexus/cache";

export interface RedisConnectionOptions {
  url: string;
  keyPrefix: string;
  tlsEnabled: boolean;
}

export function resolveRedisConfig(env: Record<string, string | undefined> = process.env): RedisConnectionOptions {
  const url = (env.REDIS_URL || "redis://localhost:6379").trim();
  return {
    url,
    keyPrefix: (env.REDIS_KEY_PREFIX || "nexus:").trim(),
    tlsEnabled: url.toLowerCase().startsWith("rediss://"),
  };
}

export function buildCacheKey(...parts: Array<string | number>): string {
  const prefix = (process.env.REDIS_KEY_PREFIX || "nexus:").trim();
  const body = parts
    .map((part) => String(part).trim().replace(/\s+/g, "_"))
    .filter(Boolean)
    .join(":");
  return `${prefix}${body}`;
}
