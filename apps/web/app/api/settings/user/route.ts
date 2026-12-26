export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/rbac";
import {
  mergeUserPreferences,
  validateUserPreferencesPatch,
} from "@/lib/settings-service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const user = await prisma.user.findUnique({
      where: { id: auth.user.sub },
      select: { id: true, preferences: true },
    });
    if (!user) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      data: mergeUserPreferences(user.preferences),
    });
  } catch (err) {
    console.error("[settings/user GET]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const body = await req.json().catch(() => null);
    const existing = await prisma.user.findUnique({
      where: { id: auth.user.sub },
      select: { id: true, preferences: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    const current = mergeUserPreferences(existing.preferences);
    const validated = validateUserPreferencesPatch(body, current);
    if (!validated.ok) {
      return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
    }

    const updated = await prisma.user.update({
      where: { id: auth.user.sub },
      data: { preferences: validated.next as never },
      select: { preferences: true },
    });

    return NextResponse.json({
      success: true,
      data: mergeUserPreferences(updated.preferences),
    });
  } catch (err) {
    console.error("[settings/user PATCH]", err);
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
