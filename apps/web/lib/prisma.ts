import { PrismaClient } from "./generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolConfig } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var _prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var _prismaPool: Pool | undefined;
}

export function buildPgPoolConfig(connectionString: string, env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const max = Math.max(2, Math.min(100, Number.parseInt(env.PG_POOL_MAX ?? "20", 10) || 20));
  const idleTimeoutMillis = Math.max(
    1000,
    Number.parseInt(env.PG_POOL_IDLE_TIMEOUT_MS ?? "30000", 10) || 30_000,
  );
  const connectionTimeoutMillis = Math.max(
    1000,
    Number.parseInt(env.PG_POOL_CONNECT_TIMEOUT_MS ?? "5000", 10) || 5000,
  );

  const sslFlag = (env.PG_SSL ?? "").trim().toLowerCase();
  const urlRequiresSsl = /sslmode=(require|verify-ca|verify-full)/i.test(connectionString);
  const useSsl = sslFlag === "true" || (sslFlag !== "false" && urlRequiresSsl);

  return {
    connectionString,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis,
    ...(useSsl
      ? {
          ssl: {
            rejectUnauthorized: env.PG_SSL_REJECT_UNAUTHORIZED !== "false",
          },
        }
      : {}),
  };
}

function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Configure PostgreSQL in .env or production environment variables.",
    );
  }
  const pool = new Pool(buildPgPoolConfig(connectionString));
  globalThis._prismaPool = pool;
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter });
}

// Re-use across hot-reloads & serverless warm containers to prevent connection exhaustion
export const prisma: PrismaClient =
  globalThis._prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis._prisma = prisma;
}

export async function closePrismaConnections(): Promise<void> {
  await prisma.$disconnect().catch(() => {});
  if (globalThis._prismaPool) {
    await globalThis._prismaPool.end().catch(() => {});
    globalThis._prismaPool = undefined;
  }
}
