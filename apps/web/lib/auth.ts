import crypto from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getClientContext } from "@/lib/rate-limit";

// ─── Constants ────────────────────────────────────────────────────────────────
export const COOKIE_NAME = "nexus_token";
export const REFRESH_COOKIE_NAME = "nexus_refresh";
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 15; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const SALT_ROUNDS = 12;

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET env variable is not set");
  return new TextEncoder().encode(secret);
}

// ─── Hashing & Opaque Tokens ──────────────────────────────────────────────────
export function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

export function generateOpaqueToken(prefix = "", byteLen = 32): string {
  return `${prefix}${crypto.randomBytes(byteLen).toString("hex")}`;
}

export function generateNumericOtp(length = 6): string {
  const max = 10 ** length;
  const num = crypto.randomInt(0, max);
  return String(num).padStart(length, "0");
}

// ─── JWT ──────────────────────────────────────────────────────────────────────
export interface JWTPayload {
  sub: string;
  email: string;
  name: string;
  role: string;
  orgId: string;
  sessionId?: string;
  tokenType?: "access" | "2fa_challenge";
  authType?: "jwt" | "api_token";
  scopes?: string[];
  tokenId?: string;
}

export async function signToken(
  payload: JWTPayload,
  expiresIn = "15m",
): Promise<string> {
  return new SignJWT({ ...payload, tokenType: payload.tokenType ?? "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecret());
}

export async function signChallengeToken(userId: string, email: string): Promise<string> {
  return new SignJWT({
    sub: userId,
    email,
    name: "",
    role: "PENDING_2FA",
    orgId: "",
    tokenType: "2fa_challenge",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(getSecret());
}

export async function verifyToken(token: string): Promise<JWTPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const parsed = payload as unknown as JWTPayload;
    if (parsed.tokenType === "2fa_challenge") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function verifyChallengeToken(
  token: string,
): Promise<{ sub: string; email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const parsed = payload as unknown as JWTPayload;
    if (parsed.tokenType !== "2fa_challenge" || !parsed.sub || !parsed.email) {
      return null;
    }
    return { sub: parsed.sub, email: parsed.email };
  } catch {
    return null;
  }
}

// ─── Password ─────────────────────────────────────────────────────────────────
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function comparePassword(
  plain: string,
  hashed: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hashed);
}

// ─── Cookie helpers ───────────────────────────────────────────────────────────
export function shouldUseSecureCookie(req?: NextRequest): boolean {
  const override = process.env.AUTH_COOKIE_SECURE?.trim().toLowerCase();
  if (override === "true") return true;
  if (override === "false") return false;

  if (req) {
    const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    if (forwardedProto) return forwardedProto === "https";
    return req.nextUrl.protocol === "https:";
  }

  return (process.env.NEXT_PUBLIC_APP_URL ?? "").trim().toLowerCase().startsWith("https://");
}

export async function setAuthCookie(token: string, req?: NextRequest): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(req),
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export async function setAuthCookies(
  accessToken: string,
  refreshToken: string,
  req?: NextRequest,
): Promise<void> {
  try {
    const cookieStore = await cookies();
    const secure = shouldUseSecureCookie(req);
    cookieStore.set(COOKIE_NAME, accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: ACCESS_TOKEN_TTL_SECONDS,
    });
    cookieStore.set(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: REFRESH_TOKEN_TTL_SECONDS,
    });
  } catch {
    // Outside Next.js request async storage (e.g. direct route unit tests),
    // callers still receive tokens in the JSON response body.
  }
}

export async function getAuthToken(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function getRefreshToken(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(REFRESH_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

export async function clearAuthCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
  cookieStore.delete(REFRESH_COOKIE_NAME);
}

// ─── Session Lifecycle (Access + Refresh Tokens) ──────────────────────────────
export interface SessionUserInput {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationId: string;
}

export async function createSession(
  user: SessionUserInput,
  req?: NextRequest,
): Promise<{
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  expiresIn: number;
}> {
  const refreshToken = generateOpaqueToken("nx_rt_", 32);
  const refreshTokenHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
  const { ipAddress, userAgent } = getClientContext(req);

  const session = await prisma.userSession.create({
    data: {
      userId: user.id,
      refreshTokenHash,
      ipAddress,
      userAgent,
      expiresAt,
    },
    select: { id: true },
  });

  const accessToken = await signToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    orgId: user.organizationId,
    sessionId: session.id,
    authType: "jwt",
  });

  return {
    accessToken,
    refreshToken,
    sessionId: session.id,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

export async function rotateRefreshSession(
  refreshToken: string,
  req?: NextRequest,
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    organizationId: string;
    organizationName: string;
    organizationPlan: string;
  };
} | null> {
  const tokenHash = hashToken(refreshToken);
  const session = await prisma.userSession.findUnique({
    where: { refreshTokenHash: tokenHash },
    include: {
      user: {
        include: { organization: true },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    return null;
  }

  const nextRefresh = generateOpaqueToken("nx_rt_", 32);
  const nextRefreshHash = hashToken(nextRefresh);
  const nextExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);
  const { ipAddress, userAgent } = getClientContext(req);

  await prisma.userSession.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: nextRefreshHash,
      expiresAt: nextExpiresAt,
      lastRefreshedAt: new Date(),
      ipAddress,
      userAgent,
    },
  });

  const accessToken = await signToken({
    sub: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: session.user.role,
    orgId: session.user.organizationId,
    sessionId: session.id,
    authType: "jwt",
  });

  return {
    accessToken,
    refreshToken: nextRefresh,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role,
      organizationId: session.user.organizationId,
      organizationName: session.user.organization.name,
      organizationPlan: session.user.organization.plan,
    },
  };
}

export async function revokeSessionByRefreshToken(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  await prisma.userSession.updateMany({
    where: { refreshTokenHash: tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ─── API Token Verification (Hashed Lookup in PostgreSQL) ─────────────────────
export async function verifyApiToken(rawToken: string): Promise<JWTPayload | null> {
  const tokenHash = hashToken(rawToken);
  const record = await prisma.apiToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        select: { id: true, email: true, name: true, role: true, organizationId: true },
      },
    },
  });

  if (!record || record.revokedAt) {
    return null;
  }
  if (record.expiresAt && record.expiresAt <= new Date()) {
    return null;
  }

  // Update lastUsedAt non-blockingly
  prisma.apiToken
    .update({
      where: { id: record.id },
      data: { lastUsedAt: new Date() },
    })
    .catch((err) => console.error("[api-token] failed updating lastUsedAt", err));

  return {
    sub: record.user.id,
    email: record.user.email,
    name: record.user.name,
    role: record.user.role,
    orgId: record.organizationId,
    authType: "api_token",
    scopes: record.scopes,
    tokenId: record.id,
  };
}

async function resolveBearerOrApiKey(
  authHeader: string | null,
  apiKeyHeader: string | null,
): Promise<JWTPayload | null> {
  const candidate =
    authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : apiKeyHeader?.trim() || "";

  if (!candidate) return null;

  if (candidate.startsWith("nx_live_") || candidate.startsWith("nx_test_")) {
    return verifyApiToken(candidate);
  }

  return verifyToken(candidate);
}

// ─── Get current user from Bearer JWT, hashed API token, or HTTP-only cookie ──
export async function getCurrentUser(req?: NextRequest): Promise<JWTPayload | null> {
  // 1. Direct NextRequest inspection
  if (req) {
    const resolved = await resolveBearerOrApiKey(
      req.headers.get("authorization"),
      req.headers.get("x-api-key"),
    );
    if (resolved) return resolved;

    const cookieVal = req.cookies.get(COOKIE_NAME)?.value;
    if (cookieVal) {
      const verified = await verifyToken(cookieVal);
      if (verified) return verified;
    }
    return null;
  }

  // 2. Incoming Next.js headers inspection
  try {
    const headerList = await headers();
    const resolved = await resolveBearerOrApiKey(
      headerList.get("authorization"),
      headerList.get("x-api-key"),
    );
    if (resolved) return resolved;
  } catch {
    // Header context not available
  }

  // 3. HTTP-only cookie inspection
  try {
    const token = await getAuthToken();
    if (token) {
      const verified = await verifyToken(token);
      if (verified) return verified;
    }
  } catch {
    // Cookie context not available
  }

  return null;
}
