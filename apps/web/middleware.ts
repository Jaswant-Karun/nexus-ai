import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose/jwt/verify";
import { isProtectedRoutePath } from "@/lib/protected-routes";
import { getTrustedOrigins } from "@/lib/env-validation";

const COOKIE_NAME = "nexus_token";

// Cache the encoded secret — avoids re-encoding on every middleware call
let _cachedSecret: Uint8Array | null = null;
function getSecret(): Uint8Array {
  if (_cachedSecret) return _cachedSecret;
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET not set");
  _cachedSecret = new TextEncoder().encode(secret);
  return _cachedSecret;
}

const AUTH_ROUTES = ["/login", "/register", "/forgot-password"];

async function verifyToken(token: string): Promise<{ role?: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (payload.tokenType === "2fa_challenge") return null;
    return { role: typeof payload.role === "string" ? payload.role : undefined };
  } catch {
    return null;
  }
}

export function applySecurityHeaders(response: NextResponse, request: NextRequest): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https" || request.nextUrl.protocol === "https:") {
    response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return response;
}

export function applyCorsHeaders(response: NextResponse, request: NextRequest): NextResponse {
  const origin = request.headers.get("origin")?.trim().replace(/\/+$/, "");
  if (!origin) return response;

  const trusted = getTrustedOrigins();
  if (trusted.includes(origin)) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Allow-Credentials", "true");
    response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id");
    response.headers.append("Vary", "Origin");
  }
  return response;
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Handle CORS preflight cleanly for API routes
  if (pathname.startsWith("/api/") && request.method === "OPTIONS") {
    const origin = request.headers.get("origin")?.trim().replace(/\/+$/, "");
    const trusted = getTrustedOrigins();
    if (origin && !trusted.includes(origin)) {
      return applySecurityHeaders(new NextResponse(null, { status: 403 }), request);
    }
    const preflight = new NextResponse(null, { status: 204 });
    applyCorsHeaders(preflight, request);
    return applySecurityHeaders(preflight, request);
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;
  const isProtected = isProtectedRoutePath(pathname);
  const isAuthRoute = AUTH_ROUTES.some((p) => pathname.startsWith(p));

  if (isProtected) {
    const fullTarget = `${pathname}${search}`;
    if (!token) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("from", fullTarget);
      return applySecurityHeaders(NextResponse.redirect(loginUrl), request);
    }

    const payload = await verifyToken(token);
    if (!payload) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("from", fullTarget);
      const response = NextResponse.redirect(loginUrl);
      response.cookies.delete(COOKIE_NAME);
      return applySecurityHeaders(response, request);
    }

    if (pathname.startsWith("/admin")) {
      const role = (payload.role ?? "").toUpperCase();
      if (role !== "ADMIN" && role !== "SYSTEM") {
        return applySecurityHeaders(NextResponse.redirect(new URL("/dashboard", request.url)), request);
      }
    }
  }

  if (isAuthRoute && token) {
    const payload = await verifyToken(token);
    if (payload) {
      return applySecurityHeaders(NextResponse.redirect(new URL("/dashboard", request.url)), request);
    }
  }

  const response = NextResponse.next();
  if (pathname.startsWith("/api/")) {
    applyCorsHeaders(response, request);
  }
  return applySecurityHeaders(response, request);
}

export const config = {
  matcher: [
    "/((?!_next|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff2?)$)(?!$).+)",
  ],
};
