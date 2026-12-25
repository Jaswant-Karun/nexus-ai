export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  getNotificationCapabilities,
  getNotificationPreferences,
  updateNotificationPreferences,
} from "@/lib/notification-service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const [prefs, tokens] = await Promise.all([
      getNotificationPreferences(auth.user.sub, auth.user.orgId),
      prisma.pushDeviceToken.findMany({
        where: { userId: auth.user.sub, active: true },
        orderBy: { lastSeenAt: "desc" },
        select: { id: true, platform: true, provider: true, deviceLabel: true, lastSeenAt: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: prefs,
      capabilities: getNotificationCapabilities(),
      devices: tokens.map((d) => ({
        ...d,
        lastSeenAt: d.lastSeenAt.toISOString(),
      })),
    });
  } catch (err) {
    console.error("[notifications/preferences GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ success: false, error: "JSON body required." }, { status: 400 });
    }

    const updated = await updateNotificationPreferences(auth.user.sub, auth.user.orgId, {
      inAppEnabled: typeof body.inAppEnabled === "boolean" ? body.inAppEnabled : undefined,
      emailEnabled: typeof body.emailEnabled === "boolean" ? body.emailEnabled : undefined,
      pushEnabled: typeof body.pushEnabled === "boolean" ? body.pushEnabled : undefined,
      smsEnabled: typeof body.smsEnabled === "boolean" ? body.smsEnabled : undefined,
      workflowCompleted:
        typeof body.workflowCompleted === "boolean" ? body.workflowCompleted : undefined,
      workflowFailed: typeof body.workflowFailed === "boolean" ? body.workflowFailed : undefined,
      documentProcessed:
        typeof body.documentProcessed === "boolean" ? body.documentProcessed : undefined,
      documentFailed: typeof body.documentFailed === "boolean" ? body.documentFailed : undefined,
      systemAlerts: typeof body.systemAlerts === "boolean" ? body.systemAlerts : undefined,
      digestFrequency: typeof body.digestFrequency === "string" ? body.digestFrequency : undefined,
      phoneNumber: body.phoneNumber === null || typeof body.phoneNumber === "string"
        ? (body.phoneNumber as string | null)
        : undefined,
    });

    return NextResponse.json({
      success: true,
      data: updated,
      capabilities: getNotificationCapabilities(),
    });
  } catch (err) {
    console.error("[notifications/preferences PUT]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
