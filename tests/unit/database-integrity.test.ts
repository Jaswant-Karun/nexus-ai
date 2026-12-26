import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

function loadEnvFallback() {
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(process.cwd(), "../../.env"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const raw = fs.readFileSync(file, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nexus_ai";
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = "nexus-test-jwt-secret-key-min-32-chars!!";
  }
}

loadEnvFallback();

describe("NEXUS AI Database Integrity, Transactions & Concurrency", () => {
  const suffix = crypto.randomBytes(4).toString("hex");
  let orgId = "";
  let userId = "";

  before(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const org = await prisma.organization.create({
      data: { name: `DB Integrity Org ${suffix}`, slug: `db-int-org-${suffix}` },
    });
    orgId = org.id;

    const user = await prisma.user.create({
      data: {
        email: `db-int-${suffix}@nexus.test`,
        name: "DB Integrity Tester",
        role: "MEMBER",
        organizationId: org.id,
      },
    });
    userId = user.id;
  });

  after(async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    if (orgId) {
      await prisma.backgroundJob.deleteMany({ where: { organizationId: orgId } });
      await prisma.project.deleteMany({ where: { organizationId: orgId } });
      await prisma.user.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  it("verifies schema.prisma and 0001_init migration table parity", () => {
    const schemaPath = path.resolve(__dirname, "../../apps/web/prisma/schema.prisma");
    const migrationPath = path.resolve(__dirname, "../../apps/web/prisma/migrations/0001_init/migration.sql");
    const schemaRaw = fs.readFileSync(schemaPath, "utf8");
    const migrationRaw = fs.readFileSync(migrationPath, "utf8");

    const modelCount = (schemaRaw.match(/^model\s+/gm) ?? []).length;
    const tableCount = (migrationRaw.match(/^CREATE TABLE\s+/gm) ?? []).length;
    assert.equal(modelCount, tableCount);
  });

  it("enforces foreign keys and unique constraints", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");

    // Foreign-key violation on invalid organizationId
    await assert.rejects(
      () =>
        prisma.project.create({
          data: {
            name: "Orphan Project",
            organizationId: "nonexistent_org_id",
            ownerId: userId,
          },
        }),
      (err: { code?: string }) => err.code === "P2003",
    );

    // Unique constraint violation on User.email
    await assert.rejects(
      () =>
        prisma.user.create({
          data: {
            email: `db-int-${suffix}@nexus.test`,
            name: "Duplicate Email",
            organizationId: orgId,
          },
        }),
      (err: { code?: string }) => err.code === "P2002",
    );
  });

  it("rolls back failed transactions atomically without leaving partial records", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");
    const rollbackName = `Rollback Project ${suffix}`;

    await assert.rejects(
      () =>
        prisma.$transaction(async (tx) => {
          await tx.project.create({
            data: {
              name: rollbackName,
              organizationId: orgId,
              ownerId: userId,
            },
          });
          throw new Error("Simulated mid-transaction failure");
        }),
      /Simulated mid-transaction failure/,
    );

    const found = await prisma.project.findFirst({
      where: { name: rollbackName, organizationId: orgId },
    });
    assert.equal(found, null);
  });

  it("handles concurrent atomic job claims cleanly so only one worker claims a job", async () => {
    const { prisma } = await import("../../apps/web/lib/prisma");

    const job = await prisma.backgroundJob.create({
      data: {
        organizationId: orgId,
        userId,
        jobType: "test_concurrent_claim",
        payload: {},
        status: "PENDING",
      },
    });

    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        prisma.backgroundJob.updateMany({
          where: { id: job.id, status: "PENDING" },
          data: { status: "PROCESSING", attempts: { increment: 1 } },
        }),
      ),
    );

    const totalClaimed = claims.reduce((sum, r) => sum + r.count, 0);
    assert.equal(totalClaimed, 1);
  });
});
