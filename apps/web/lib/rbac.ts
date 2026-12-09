import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser, type JWTPayload } from "@/lib/auth";

export type PlatformRole = "ADMIN" | "MEMBER" | "GUEST" | "SYSTEM";

export function normalizeRole(role?: string | null): string {
  return (role ?? "").trim().toUpperCase();
}

export function hasRole(user: JWTPayload | null, allowedRoles: PlatformRole[]): boolean {
  if (!user) return false;
  return allowedRoles.includes(normalizeRole(user.role) as PlatformRole);
}

export function hasScope(user: JWTPayload | null, requiredScope: string): boolean {
  if (!user) return false;
  if (user.authType !== "api_token") return true;
  const scopes = user.scopes ?? [];
  return (
    scopes.includes("*") ||
    scopes.includes("full_access") ||
    scopes.includes("Full Access (Read/Write)") ||
    scopes.includes(requiredScope)
  );
}

export type AuthCheckResult =
  | { ok: true; user: JWTPayload }
  | { ok: false; response: NextResponse };

export async function requireAuth(
  req?: NextRequest,
  options?: { roles?: PlatformRole[]; scope?: string },
): Promise<AuthCheckResult> {
  const user = await getCurrentUser(req);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: "Authentication required." },
        { status: 401 },
      ),
    };
  }

  if (options?.roles && !hasRole(user, options.roles)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: "Forbidden: insufficient role permissions." },
        { status: 403 },
      ),
    };
  }

  if (options?.scope && !hasScope(user, options.scope)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: `Forbidden: missing required scope '${options.scope}'.` },
        { status: 403 },
      ),
    };
  }

  return { ok: true, user };
}
