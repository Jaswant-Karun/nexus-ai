import { EventEmitter } from "node:events";
import { prisma } from "@/lib/prisma";
import { isEmailConfigured, sendMail } from "@/lib/mailer";

export type NotificationKind =
  | "workflow_completed"
  | "workflow_failed"
  | "document_processed"
  | "document_failed"
  | "agent"
  | "system"
  | "security";

export type NotificationCategory = "workflow" | "document" | "agent" | "system";

export interface NotificationCapabilities {
  inApp: true;
  emailConfigured: boolean;
  pushConfigured: boolean;
  smsConfigured: boolean;
  emailProvider: "resend" | "smtp" | null;
  pushProvider: "fcm" | "webhook" | null;
  smsProvider: "twilio" | null;
}

export interface ChannelOutcome {
  status: "sent" | "skipped" | "failed";
  provider?: string;
  reason?: string;
  error?: string;
  deliveredCount?: number;
}

export interface DispatchNotificationInput {
  organizationId: string;
  userId: string;
  kind: NotificationKind;
  category?: NotificationCategory;
  title: string;
  body: string;
  entityType?: string;
  entityId?: string;
  deepLink?: string;
  webPath?: string;
  idempotencyKey?: string;
  forceChannels?: boolean;
}

declare global {
  // eslint-disable-next-line no-var
  var _nexusNotificationBus: EventEmitter | undefined;
}

export function getNotificationBus(): EventEmitter {
  if (!globalThis._nexusNotificationBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(100);
    globalThis._nexusNotificationBus = emitter;
  }
  return globalThis._nexusNotificationBus;
}

export function isPushConfigured(): boolean {
  return Boolean(process.env.FCM_SERVER_KEY?.trim() || process.env.PUSH_WEBHOOK_URL?.trim());
}

export function isSmsConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim(),
  );
}

export function getNotificationCapabilities(): NotificationCapabilities {
  const emailOk = isEmailConfigured();
  const pushOk = isPushConfigured();
  const smsOk = isSmsConfigured();
  return {
    inApp: true,
    emailConfigured: emailOk,
    pushConfigured: pushOk,
    smsConfigured: smsOk,
    emailProvider: emailOk ? (process.env.RESEND_API_KEY?.trim() ? "resend" : "smtp") : null,
    pushProvider: pushOk ? (process.env.PUSH_WEBHOOK_URL?.trim() ? "webhook" : "fcm") : null,
    smsProvider: smsOk ? "twilio" : null,
  };
}

function inferCategory(kind: NotificationKind, explicit?: NotificationCategory): NotificationCategory {
  if (explicit) return explicit;
  if (kind.startsWith("workflow_")) return "workflow";
  if (kind.startsWith("document_")) return "document";
  if (kind === "agent") return "agent";
  return "system";
}

export async function getNotificationPreferences(userId: string, organizationId: string) {
  const existing = await prisma.notificationPreference.findUnique({
    where: { userId },
  });
  if (existing) return existing;
  return prisma.notificationPreference.create({
    data: {
      userId,
      organizationId,
    },
  });
}

export async function updateNotificationPreferences(
  userId: string,
  organizationId: string,
  patch: Partial<{
    inAppEnabled: boolean;
    emailEnabled: boolean;
    pushEnabled: boolean;
    smsEnabled: boolean;
    workflowCompleted: boolean;
    workflowFailed: boolean;
    documentProcessed: boolean;
    documentFailed: boolean;
    systemAlerts: boolean;
    digestFrequency: string;
    phoneNumber: string | null;
  }>,
) {
  await getNotificationPreferences(userId, organizationId);
  return prisma.notificationPreference.update({
    where: { userId },
    data: {
      ...(typeof patch.inAppEnabled === "boolean" ? { inAppEnabled: patch.inAppEnabled } : {}),
      ...(typeof patch.emailEnabled === "boolean" ? { emailEnabled: patch.emailEnabled } : {}),
      ...(typeof patch.pushEnabled === "boolean" ? { pushEnabled: patch.pushEnabled } : {}),
      ...(typeof patch.smsEnabled === "boolean" ? { smsEnabled: patch.smsEnabled } : {}),
      ...(typeof patch.workflowCompleted === "boolean"
        ? { workflowCompleted: patch.workflowCompleted }
        : {}),
      ...(typeof patch.workflowFailed === "boolean" ? { workflowFailed: patch.workflowFailed } : {}),
      ...(typeof patch.documentProcessed === "boolean"
        ? { documentProcessed: patch.documentProcessed }
        : {}),
      ...(typeof patch.documentFailed === "boolean" ? { documentFailed: patch.documentFailed } : {}),
      ...(typeof patch.systemAlerts === "boolean" ? { systemAlerts: patch.systemAlerts } : {}),
      ...(typeof patch.digestFrequency === "string" &&
      ["instant", "hourly", "daily"].includes(patch.digestFrequency)
        ? { digestFrequency: patch.digestFrequency }
        : {}),
      ...(patch.phoneNumber !== undefined
        ? { phoneNumber: patch.phoneNumber?.trim() || null }
        : {}),
    },
  });
}

export async function registerPushDeviceToken(params: {
  userId: string;
  organizationId: string;
  token: string;
  platform?: string;
  provider?: string;
  deviceLabel?: string;
}) {
  const token = params.token.trim();
  if (!token) {
    throw new Error("Push device token is required.");
  }
  return prisma.pushDeviceToken.upsert({
    where: { token },
    create: {
      userId: params.userId,
      organizationId: params.organizationId,
      token,
      platform: (params.platform || "android").toLowerCase(),
      provider: (params.provider || "fcm").toLowerCase(),
      deviceLabel: params.deviceLabel?.trim() || null,
      active: true,
      lastSeenAt: new Date(),
    },
    update: {
      userId: params.userId,
      organizationId: params.organizationId,
      platform: (params.platform || "android").toLowerCase(),
      provider: (params.provider || "fcm").toLowerCase(),
      deviceLabel: params.deviceLabel?.trim() || undefined,
      active: true,
      lastSeenAt: new Date(),
    },
  });
}

export async function unregisterPushDeviceToken(userId: string, token: string) {
  return prisma.pushDeviceToken.updateMany({
    where: { userId, token: token.trim() },
    data: { active: false },
  });
}

async function deliverPushToTokens(params: {
  tokens: Array<{ id: string; token: string; platform: string; provider: string }>;
  title: string;
  body: string;
  deepLink?: string;
  kind: string;
}): Promise<ChannelOutcome> {
  if (params.tokens.length === 0) {
    return { status: "skipped", reason: "no_registered_devices" };
  }

  const webhookUrl = process.env.PUSH_WEBHOOK_URL?.trim();
  const fcmKey = process.env.FCM_SERVER_KEY?.trim();

  if (!webhookUrl && !fcmKey) {
    return { status: "skipped", reason: "push_provider_not_configured" };
  }

  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tokens: params.tokens.map((t) => ({
            token: t.token,
            platform: t.platform,
            provider: t.provider,
          })),
          notification: {
            title: params.title,
            body: params.body,
            kind: params.kind,
            deepLink: params.deepLink ?? null,
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        return {
          status: "failed",
          provider: "webhook",
          error: `Push webhook returned HTTP ${res.status}`,
        };
      }
      return { status: "sent", provider: "webhook", deliveredCount: params.tokens.length };
    } catch (err) {
      return {
        status: "failed",
        provider: "webhook",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // Legacy FCM HTTP delivery when FCM_SERVER_KEY is configured
  let sentCount = 0;
  let lastError: string | undefined;
  for (const device of params.tokens) {
    try {
      const res = await fetch("https://fcm.googleapis.com/fcm/send", {
        method: "POST",
        headers: {
          Authorization: `key=${fcmKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: device.token,
          notification: {
            title: params.title,
            body: params.body,
          },
          data: {
            kind: params.kind,
            deepLink: params.deepLink ?? "",
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        sentCount++;
      } else {
        lastError = `FCM HTTP ${res.status}`;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  if (sentCount > 0) {
    return { status: "sent", provider: "fcm", deliveredCount: sentCount };
  }
  return { status: "failed", provider: "fcm", error: lastError ?? "FCM delivery failed" };
}

async function deliverSms(params: {
  phoneNumber: string | null | undefined;
  title: string;
  body: string;
}): Promise<ChannelOutcome> {
  if (!isSmsConfigured()) {
    return { status: "skipped", reason: "sms_provider_not_configured" };
  }
  const to = params.phoneNumber?.trim();
  if (!to) {
    return { status: "skipped", reason: "no_phone_number" };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const auth = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();

  try {
    const form = new URLSearchParams({
      To: to,
      From: from,
      Body: `[NEXUS AI] ${params.title}: ${params.body}`.slice(0, 320),
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${auth}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return { status: "failed", provider: "twilio", error: `Twilio HTTP ${res.status}` };
    }
    return { status: "sent", provider: "twilio", deliveredCount: 1 };
  } catch (err) {
    return {
      status: "failed",
      provider: "twilio",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function isEventEnabledForUser(
  kind: NotificationKind,
  prefs: {
    workflowCompleted: boolean;
    workflowFailed: boolean;
    documentProcessed: boolean;
    documentFailed: boolean;
    systemAlerts: boolean;
  },
): boolean {
  switch (kind) {
    case "workflow_completed":
      return prefs.workflowCompleted;
    case "workflow_failed":
      return prefs.workflowFailed;
    case "document_processed":
      return prefs.documentProcessed;
    case "document_failed":
      return prefs.documentFailed;
    default:
      return prefs.systemAlerts;
  }
}

/**
 * Persists a notification (with idempotency deduplication) and dispatches across
 * enabled + configured channels (in-app, email, push, SMS) without fabricating success.
 */
export async function dispatchNotification(input: DispatchNotificationInput) {
  if (input.idempotencyKey) {
    const existing = await prisma.notification.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { created: false, deduplicated: true, suppressed: false, notification: existing };
    }
  }

  const [user, prefs, deviceTokens] = await Promise.all([
    prisma.user.findUnique({
      where: { id: input.userId },
      select: { id: true, email: true, name: true },
    }),
    getNotificationPreferences(input.userId, input.organizationId),
    prisma.pushDeviceToken.findMany({
      where: { userId: input.userId, active: true },
      select: { id: true, token: true, platform: true, provider: true },
    }),
  ]);

  if (!user) {
    return { created: false, deduplicated: false, suppressed: true, notification: null };
  }

  if (!input.forceChannels && !isEventEnabledForUser(input.kind, prefs)) {
    return {
      created: false,
      deduplicated: false,
      suppressed: true,
      reason: "disabled_by_user_preference",
      notification: null,
    };
  }

  const deliveryMeta: Record<string, ChannelOutcome> = {};
  const channelsDelivered: string[] = [];

  if (input.forceChannels || prefs.inAppEnabled) {
    channelsDelivered.push("in_app");
    deliveryMeta.in_app = { status: "sent", deliveredCount: 1 };
  } else {
    deliveryMeta.in_app = { status: "skipped", reason: "disabled_by_preference" };
  }

  if (input.forceChannels || prefs.emailEnabled) {
    if (!isEmailConfigured()) {
      deliveryMeta.email = { status: "skipped", reason: "email_provider_not_configured" };
    } else if (!user.email) {
      deliveryMeta.email = { status: "skipped", reason: "missing_user_email" };
    } else {
      try {
        const res = await sendMail({
          to: user.email,
          subject: `[NEXUS AI] ${input.title}`,
          text: `${input.title}\n\n${input.body}${input.webPath ? `\n\nOpen: ${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}${input.webPath}` : ""}`,
        });
        channelsDelivered.push("email");
        deliveryMeta.email = { status: "sent", provider: res.provider, deliveredCount: 1 };
      } catch (err) {
        deliveryMeta.email = {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
  } else {
    deliveryMeta.email = { status: "skipped", reason: "disabled_by_preference" };
  }

  if (input.forceChannels || prefs.pushEnabled) {
    const pushOutcome = await deliverPushToTokens({
      tokens: deviceTokens,
      title: input.title,
      body: input.body,
      deepLink: input.deepLink,
      kind: input.kind,
    });
    deliveryMeta.push = pushOutcome;
    if (pushOutcome.status === "sent") {
      channelsDelivered.push("push");
    }
  } else {
    deliveryMeta.push = { status: "skipped", reason: "disabled_by_preference" };
  }

  if (prefs.smsEnabled) {
    const smsOutcome = await deliverSms({
      phoneNumber: prefs.phoneNumber,
      title: input.title,
      body: input.body,
    });
    deliveryMeta.sms = smsOutcome;
    if (smsOutcome.status === "sent") {
      channelsDelivered.push("sms");
    }
  } else {
    deliveryMeta.sms = { status: "skipped", reason: "disabled_by_preference" };
  }

  const category = inferCategory(input.kind, input.category);

  let record;
  try {
    record = await prisma.notification.create({
      data: {
        organizationId: input.organizationId,
        userId: input.userId,
        kind: input.kind,
        category,
        title: input.title,
        body: input.body,
        read: !(input.forceChannels || prefs.inAppEnabled),
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        deepLink: input.deepLink ?? null,
        webPath: input.webPath ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        channelsDelivered,
        deliveryMeta: deliveryMeta as object,
      },
    });
  } catch (err) {
    // Concurrent unique constraint safety on idempotencyKey
    if (input.idempotencyKey) {
      const raceExisting = await prisma.notification.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (raceExisting) {
        return { created: false, deduplicated: true, suppressed: false, notification: raceExisting };
      }
    }
    throw err;
  }

  getNotificationBus().emit(`user:${input.userId}`, {
    id: record.id,
    kind: record.kind,
    category: record.category,
    title: record.title,
    body: record.body,
    read: record.read,
    deepLink: record.deepLink,
    webPath: record.webPath,
    entityType: record.entityType,
    entityId: record.entityId,
    channelsDelivered: record.channelsDelivered,
    createdAt: record.createdAt.toISOString(),
  });

  return { created: true, deduplicated: false, suppressed: false, notification: record };
}

export async function notifyWorkflowOutcome(params: {
  executionId: string;
  workflowId: string;
  workflowName: string;
  organizationId: string;
  userId: string;
  status: "COMPLETED" | "FAILED";
  durationMs: number;
  completedNodes: number;
  totalNodes: number;
  error?: string | null;
}) {
  const succeeded = params.status === "COMPLETED";
  return dispatchNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    kind: succeeded ? "workflow_completed" : "workflow_failed",
    category: "workflow",
    title: succeeded
      ? `Workflow Completed: ${params.workflowName}`
      : `Workflow Failed: ${params.workflowName}`,
    body: succeeded
      ? `${params.completedNodes}/${params.totalNodes} node(s) succeeded in ${params.durationMs}ms.`
      : params.error?.trim() || `Execution halted after ${params.durationMs}ms (${params.completedNodes}/${params.totalNodes} completed).`,
    entityType: "workflow_execution",
    entityId: params.executionId,
    deepLink: `nexusai://workflows/${params.executionId}`,
    webPath: `/workflows/execution?id=${encodeURIComponent(params.executionId)}`,
    idempotencyKey: `wf-outcome:${params.executionId}:${params.status}`,
  });
}

export async function notifyDocumentOutcome(params: {
  fileId: string;
  documentId?: string | null;
  organizationId: string;
  userId: string;
  title: string;
  status: "INDEXED" | "FAILED";
  chunkCount?: number;
  error?: string | null;
}) {
  const succeeded = params.status === "INDEXED";
  return dispatchNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    kind: succeeded ? "document_processed" : "document_failed",
    category: "document",
    title: succeeded ? `Document Indexed: ${params.title}` : `Document Processing Failed: ${params.title}`,
    body: succeeded
      ? `Vector extraction completed cleanly (${params.chunkCount ?? 0} chunks indexed for RAG).`
      : params.error?.trim() || "Document pipeline failed permanently after retries.",
    entityType: "knowledge_document",
    entityId: params.documentId ?? params.fileId,
    deepLink: "nexusai://knowledge",
    webPath: "/knowledge",
    idempotencyKey: `doc-outcome:${params.fileId}:${params.status}`,
  });
}

export async function listUserNotifications(params: {
  userId: string;
  organizationId: string;
  filter?: string;
  limit?: number;
}) {
  const filter = (params.filter ?? "all").toLowerCase();
  const where = {
    userId: params.userId,
    organizationId: params.organizationId,
    ...(filter === "unread"
      ? { read: false }
      : ["workflow", "document", "agent", "system"].includes(filter)
        ? { category: filter }
        : {}),
  };

  const [items, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: Math.min(100, Math.max(1, params.limit ?? 50)),
    }),
    prisma.notification.count({
      where: { userId: params.userId, organizationId: params.organizationId, read: false },
    }),
  ]);

  return {
    items,
    unreadCount,
    capabilities: getNotificationCapabilities(),
  };
}

export async function markNotificationRead(userId: string, organizationId: string, id: string) {
  return prisma.notification.updateMany({
    where: { id, userId, organizationId },
    data: { read: true, readAt: new Date() },
  });
}

export async function markAllNotificationsRead(userId: string, organizationId: string) {
  return prisma.notification.updateMany({
    where: { userId, organizationId, read: false },
    data: { read: true, readAt: new Date() },
  });
}

export async function deleteNotification(userId: string, organizationId: string, id: string) {
  return prisma.notification.deleteMany({
    where: { id, userId, organizationId },
  });
}
