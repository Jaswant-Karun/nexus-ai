/**
 * NEXUS AI — Database Package Export
 *
 * NOTE: The canonical Prisma schema and live PostgreSQL client reside in
 * `apps/web/prisma/schema.prisma` and `apps/web/lib/prisma.ts`.
 * This workspace package is retained for shared storage-engine type exports.
 */

export interface DatabaseClientConfig {
  connectionString: string;
}

export class MockDatabaseClient {
  private connectionString: string;

  constructor(config: DatabaseClientConfig) {
    this.connectionString = config.connectionString;
  }

  public async connect(): Promise<boolean> {
    return true;
  }

  public async disconnect(): Promise<void> {
    return;
  }

  public getStatus() {
    return {
      connected: true,
      provider: "postgresql",
      target: this.connectionString,
    };
  }
}

export function createDatabaseClient(connectionString: string): MockDatabaseClient {
  return new MockDatabaseClient({ connectionString });
}

// ── Export AI-Aware Intelligent Storage Engine Module ───────────────────────
export * from "./types/storage-engine";
export * from "./repositories/storage-repository";
export * from "./seeds/storage_seed";
