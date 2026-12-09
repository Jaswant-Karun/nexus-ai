import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/lib/generated/prisma/client";

export interface SecurityEventInput {
  userId?: string | null;
  organizationId?: string | null;
  email?: string | null;
  event: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export async function logSecurityEvent(input: SecurityEventInput): Promise<void> {
  try {
    await prisma.securityAuditLog.create({
      data: {
        userId: input.userId ?? null,
        organizationId: input.organizationId ?? null,
        email: input.email ?? null,
        event: input.event,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
        metadata: (input.metadata as Prisma.InputJsonValue | undefined) ?? undefined,
      },
    });
  } catch (err) {
    console.error("[security-audit] Failed to record event:", input.event, err);
  }
}
