import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const COOKIE_NAME = "nexus_token";

interface VerifiedJwtPayload {
	sub?: string;
	role?: string;
	exp?: number;
	tokenType?: string;
}

function base64UrlToUint8Array(input: string): Uint8Array {
	const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
	const binary = atob(padded);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

async function verifyHs256Jwt(token: string, secret: string): Promise<VerifiedJwtPayload | null> {
	const parts = token.split(".");
	if (parts.length !== 3) return null;
	const [headerB64, payloadB64, signatureB64] = parts;

	try {
		const headerJson = new TextDecoder().decode(base64UrlToUint8Array(headerB64));
		const header = JSON.parse(headerJson) as { alg?: string };
		if (header.alg !== "HS256") return null;

		const keyData = new TextEncoder().encode(secret);
		const key = await crypto.subtle.importKey(
			"raw",
			keyData,
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["verify"],
		);

		const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
		const signatureBytes = base64UrlToUint8Array(signatureB64);
		const valid = await crypto.subtle.verify(
			"HMAC",
			key,
			signatureBytes.buffer as ArrayBuffer,
			signingInput,
		);
		if (!valid) return null;

		const payloadJson = new TextDecoder().decode(base64UrlToUint8Array(payloadB64));
		const payload = JSON.parse(payloadJson) as VerifiedJwtPayload;

		if (payload.tokenType === "2fa_challenge") return null;
		if (typeof payload.exp === "number" && payload.exp <= Math.floor(Date.now() / 1000)) {
			return null;
		}
		return payload;
	} catch {
		return null;
	}
}

export async function middleware(request: NextRequest) {
	const { pathname } = request.nextUrl;

	if (pathname.startsWith("/api/health") || pathname === "/unauthorized") {
		return NextResponse.next();
	}

	const secret = process.env.JWT_SECRET;
	const cookieToken = request.cookies.get(COOKIE_NAME)?.value;
	const authHeader = request.headers.get("authorization");
	const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
	const token = cookieToken || bearerToken;

	if (!secret || secret.trim().length < 16 || !token) {
		if (pathname.startsWith("/api/")) {
			return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
		}
		const loginUrl = new URL(
			process.env.NEXT_PUBLIC_WEB_URL ? `${process.env.NEXT_PUBLIC_WEB_URL}/login` : "http://localhost:3000/login",
		);
		loginUrl.searchParams.set("redirect", request.url);
		return NextResponse.redirect(loginUrl);
	}

	const payload = await verifyHs256Jwt(token, secret);
	if (!payload) {
		if (pathname.startsWith("/api/")) {
			return NextResponse.json({ success: false, error: "Invalid or expired token" }, { status: 401 });
		}
		const loginUrl = new URL(
			process.env.NEXT_PUBLIC_WEB_URL ? `${process.env.NEXT_PUBLIC_WEB_URL}/login` : "http://localhost:3000/login",
		);
		loginUrl.searchParams.set("redirect", request.url);
		return NextResponse.redirect(loginUrl);
	}

	const role = typeof payload.role === "string" ? payload.role.toUpperCase() : "";
	if (role !== "ADMIN" && role !== "SYSTEM") {
		return NextResponse.json({ success: false, error: "Forbidden: ADMIN role required" }, { status: 403 });
	}

	return NextResponse.next();
}

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
