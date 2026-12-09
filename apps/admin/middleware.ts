import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { jwtVerify } from "jose/jwt/verify";

const COOKIE_NAME = "nexus_token";

function getJwtSecret(): Uint8Array | null {
	const secret = process.env.JWT_SECRET;
	if (!secret || secret.trim().length < 16) return null;
	return new TextEncoder().encode(secret);
}

export async function middleware(request: NextRequest) {
	const { pathname } = request.nextUrl;

	if (pathname.startsWith("/api/health") || pathname === "/unauthorized") {
		return NextResponse.next();
	}

	const secret = getJwtSecret();
	const cookieToken = request.cookies.get(COOKIE_NAME)?.value;
	const authHeader = request.headers.get("authorization");
	const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
	const token = cookieToken || bearerToken;

	if (!secret || !token) {
		if (pathname.startsWith("/api/")) {
			return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
		}
		const loginUrl = new URL(process.env.NEXT_PUBLIC_WEB_URL ? `${process.env.NEXT_PUBLIC_WEB_URL}/login` : "http://localhost:3000/login");
		loginUrl.searchParams.set("redirect", request.url);
		return NextResponse.redirect(loginUrl);
	}

	try {
		const { payload } = await jwtVerify(token, secret);
		const role = typeof payload.role === "string" ? payload.role.toUpperCase() : "";
		if (role !== "ADMIN" && role !== "SYSTEM") {
			if (pathname.startsWith("/api/")) {
				return NextResponse.json({ success: false, error: "Forbidden: ADMIN role required" }, { status: 403 });
			}
			return NextResponse.json({ success: false, error: "Forbidden: ADMIN role required" }, { status: 403 });
		}
		return NextResponse.next();
	} catch {
		if (pathname.startsWith("/api/")) {
			return NextResponse.json({ success: false, error: "Invalid or expired token" }, { status: 401 });
		}
		const loginUrl = new URL(process.env.NEXT_PUBLIC_WEB_URL ? `${process.env.NEXT_PUBLIC_WEB_URL}/login` : "http://localhost:3000/login");
		loginUrl.searchParams.set("redirect", request.url);
		return NextResponse.redirect(loginUrl);
	}
}

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
