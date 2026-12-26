export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/rbac";
import {
  getTrustedOrigins,
  validateProductionEnvironment,
} from "@/lib/env-validation";
import { isEmailConfigured } from "@/lib/mailer";

/**
 * GET /api/health/config
 * Admin-only configuration status endpoint.
 * Reports boolean readiness and validation warnings without ever exposing secret values.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, { roles: ["ADMIN", "SYSTEM"] });
  if (!auth.ok) return auth.response;

  const envReport = validateProductionEnvironment();
  const isSet = (key: string) => Boolean(process.env[key]?.trim());

  return NextResponse.json(
    {
      success: true,
      data: {
        environment: envReport.environment,
        valid: envReport.valid,
        errors: envReport.errors,
        warnings: envReport.warnings,
        checks: envReport.checks,
        trustedOrigins: getTrustedOrigins(),
        variables: {
          JWT_SECRET: isSet("JWT_SECRET"),
          AUTH_COOKIE_SECURE: process.env.AUTH_COOKIE_SECURE ?? "auto",
          DATABASE_URL: isSet("DATABASE_URL") || isSet("POSTGRES_URL"),
          PG_SSL: process.env.PG_SSL ?? "auto",
          REDIS_URL: isSet("REDIS_URL"),
          QDRANT_URL: isSet("QDRANT_URL"),
          CORS_ALLOWED_ORIGINS: isSet("CORS_ALLOWED_ORIGINS"),
          GOOGLE_AI_API_KEY: isSet("GOOGLE_AI_API_KEY"),
          OPENAI_API_KEY: isSet("OPENAI_API_KEY"),
          ANTHROPIC_API_KEY: isSet("ANTHROPIC_API_KEY"),
          TAVILY_API_KEY: isSet("TAVILY_API_KEY"),
          SMTP_HOST: isSet("SMTP_HOST"),
          SMTP_PORT: isSet("SMTP_PORT"),
          SMTP_USER: isSet("SMTP_USER"),
          SMTP_PASSWORD: isSet("SMTP_PASSWORD") || isSet("SMTP_PASS"),
          RESEND_API_KEY: isSet("RESEND_API_KEY"),
          EMAIL_READY: isEmailConfigured(),
        },
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
