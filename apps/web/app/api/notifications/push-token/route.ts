export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  getNotificationCapabilities,
  registerPushDeviceToken,
  unregisterPushDeviceToken,
} from "@/lib/notification-service";

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const body = (await req.json().catch(() => null)) as {
      token?: string;
      platform?: string;
      provider?: string;
      deviceLabel?: string;
    } | null;

    if (!body?.token || !body.token.trim()) {
      return NextResponse.json(
        { success: false, error: "Push device token is required." },
        { status: 400 },
      );
    }

    const saved = await registerPushDeviceToken({
      userId: auth.user.sub,
      organizationId: auth.user.orgId,
      token: body.token,
      platform: body.platform,
      provider: body.provider,
      deviceLabel: body.deviceLabel,
    });

    return NextResponse.json(
      {
        success: true,
        data: {
          id: saved.id,
          platform: saved.platform,
          provider: saved.provider,
          deviceLabel: saved.deviceLabel,
          active: saved.active,
        },
        capabilities: getNotificationCapabilities(),
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[notifications/push-token POST]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const token =
      req.nextUrl.searchParams.get("token")?.trim() ??
      ((await req.json().catch(() => ({}))) as { token?: string }).token?.trim() ??
      "";
    if (!token) {
      return NextResponse.json({ success: false, error: "token is required." }, { status: 400 });
    }

    await unregisterPushDeviceToken(auth.user.sub, token);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[notifications/push-token DELETE]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
