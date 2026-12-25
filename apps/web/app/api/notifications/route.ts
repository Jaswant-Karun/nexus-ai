export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  deleteNotification,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notification-service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const filter = req.nextUrl.searchParams.get("filter") ?? "all";
    const limitParam = Number.parseInt(req.nextUrl.searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(limitParam) ? limitParam : 50;

    const result = await listUserNotifications({
      userId: user.sub,
      organizationId: user.orgId,
      filter,
      limit,
    });

    return NextResponse.json({
      success: true,
      data: result.items.map((n) => ({
        id: n.id,
        kind: n.kind,
        category: n.category,
        title: n.title,
        body: n.body,
        read: n.read,
        readAt: n.readAt?.toISOString() ?? null,
        entityType: n.entityType,
        entityId: n.entityId,
        deepLink: n.deepLink,
        webPath: n.webPath,
        channelsDelivered: n.channelsDelivered,
        deliveryMeta: n.deliveryMeta,
        createdAt: n.createdAt.toISOString(),
      })),
      unreadCount: result.unreadCount,
      capabilities: result.capabilities,
    });
  } catch (err) {
    console.error("[notifications GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;
    const { user } = auth;

    const body = (await req.json().catch(() => ({}))) as {
      action?: "read-all" | "read" | "delete";
      id?: string;
    };

    if (body.action === "read" && body.id) {
      await markNotificationRead(user.sub, user.orgId, body.id);
      return NextResponse.json({ success: true, action: "read", id: body.id });
    }

    if (body.action === "delete" && body.id) {
      await deleteNotification(user.sub, user.orgId, body.id);
      return NextResponse.json({ success: true, action: "delete", id: body.id });
    }

    await markAllNotificationsRead(user.sub, user.orgId);
    return NextResponse.json({ success: true, action: "read-all" });
  } catch (err) {
    console.error("[notifications PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
