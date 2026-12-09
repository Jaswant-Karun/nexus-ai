/**
 * GET /api/auth/clear
 * Clears the auth cookie and redirects to /login.
 * Use this if you're stuck in a redirect loop after a session change.
 */
import { NextResponse } from "next/server";
import { COOKIE_NAME, REFRESH_COOKIE_NAME } from "@/lib/auth";

export async function GET() {
  const response = NextResponse.redirect(
    new URL("/login", process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000")
  );
  response.cookies.delete(COOKIE_NAME);
  response.cookies.delete(REFRESH_COOKIE_NAME);
  return response;
}
