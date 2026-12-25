import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const CANONICAL_WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL ?? "http://localhost:3000").replace(
	/\/$/,
	"",
);

const PATH_MAP: Record<string, string> = {
	"/": "/admin",
	"/dashboard": "/admin",
	"/ai-models": "/admin/models",
	"/subscriptions": "/admin/organizations",
	"/monitoring": "/admin/system",
	"/agents": "/admin/agents",
	"/analytics": "/admin/analytics",
	"/logs": "/admin/logs",
	"/organizations": "/admin/organizations",
	"/prompts": "/admin/prompts",
	"/security": "/admin/security",
	"/settings": "/admin/settings",
	"/system": "/admin/system",
	"/users": "/admin/users",
};

/**
 * Consolidates the legacy standalone `apps/admin` entrypoint onto the canonical
 * NEXUS AI Administration Console hosted inside `apps/web/app/admin`.
 */
export function middleware(request: NextRequest) {
	const { pathname, search } = request.nextUrl;

	if (pathname.startsWith("/api/health")) {
		return NextResponse.json({
			success: true,
			status: "redirecting",
			canonicalAdminUrl: `${CANONICAL_WEB_URL}/admin`,
		});
	}

	const mappedPath =
		PATH_MAP[pathname] ??
		(pathname.startsWith("/admin") ? pathname : `/admin${pathname}`);

	if (pathname.startsWith("/api/")) {
		return NextResponse.json(
			{
				success: false,
				error: "Consolidated to canonical web admin APIs.",
				canonicalBaseUrl: `${CANONICAL_WEB_URL}/api/admin`,
			},
			{ status: 410 },
		);
	}

	return NextResponse.redirect(`${CANONICAL_WEB_URL}${mappedPath}${search}`);
}

export const config = {
	matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
