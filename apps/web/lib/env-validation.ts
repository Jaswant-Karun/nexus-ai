export interface EnvValidationResult {
  valid: boolean;
  environment: string;
  errors: string[];
  warnings: string[];
  checks: {
    jwtSecretConfigured: boolean;
    jwtSecretStrong: boolean;
    databaseConfigured: boolean;
    redisConfigured: boolean;
    qdrantConfigured: boolean;
    aiProviderConfigured: boolean;
    appUrlHttpsInProd: boolean;
    cookieSecure: boolean;
    bgWorkerExternalized: boolean;
  };
}

const KNOWN_WEAK_SECRETS = new Set([
  "change-this-to-a-long-random-secret-in-production",
  "nexus-dev-jwt-secret-change-in-production",
  "nexus-enterprise-jwt-super-secret-key-2026",
  "ci-test-jwt-secret-must-be-at-least-32-chars",
  "secret",
  "changeme",
]);

export function isWeakJwtSecret(secret: string | undefined): boolean {
  const s = (secret ?? "").trim();
  if (!s || s.length < 32) return true;
  if (KNOWN_WEAK_SECRETS.has(s.toLowerCase())) return true;
  return false;
}

export function getTrustedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw =
    env.CORS_ALLOWED_ORIGINS ||
    env.TRUSTED_ORIGINS ||
    env.GATEWAY_ALLOWED_ORIGINS ||
    "";
  const items = raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o.length > 0 && o !== "*");

  const appUrl = (env.NEXT_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  if (appUrl && !items.includes(appUrl)) items.push(appUrl);

  if (env.NODE_ENV !== "production") {
    for (const devOrigin of [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://localhost:3001",
    ]) {
      if (!items.includes(devOrigin)) items.push(devOrigin);
    }
  }
  return items;
}

const LOOPBACK_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;

export function isTrustedOrigin(
  origin: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const normalized = (origin ?? "").trim().replace(/\/+$/, "");
  if (!normalized) return false;

  const trusted = getTrustedOrigins(env);
  if (trusted.includes(normalized)) {
    return true;
  }

  // Allow ephemeral local dev ports (e.g. Flutter Web `flutter run -d chrome`)
  // when localhost CORS is permitted in non-prod or local Docker stacks.
  if (env.CORS_ALLOW_LOCALHOST === "false") {
    return false;
  }

  const localhostExplicitlyConfigured =
    env.CORS_ALLOW_LOCALHOST === "true" ||
    trusted.some((item) => LOOPBACK_ORIGIN_RE.test(item));

  if ((env.NODE_ENV !== "production" || localhostExplicitlyConfigured) && LOOPBACK_ORIGIN_RE.test(normalized)) {
    return true;
  }

  return false;
}

export function validateProductionEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): EnvValidationResult {
  const nodeEnv = (env.NODE_ENV ?? "development").trim().toLowerCase();
  const isProd = nodeEnv === "production";
  const errors: string[] = [];
  const warnings: string[] = [];

  const jwt = env.JWT_SECRET?.trim() ?? "";
  const jwtConfigured = jwt.length > 0;
  const jwtStrong = !isWeakJwtSecret(jwt);
  if (!jwtConfigured) {
    errors.push("JWT_SECRET is not set.");
  } else if (!jwtStrong) {
    const msg = "JWT_SECRET is weak or matches a default placeholder (minimum 32 random chars required).";
    if (isProd) errors.push(msg);
    else warnings.push(msg);
  }

  const dbUrl = (env.DATABASE_URL ?? env.POSTGRES_URL ?? "").trim();
  const dbConfigured = /^postgres(ql)?:\/\//i.test(dbUrl);
  if (!dbConfigured) {
    errors.push("DATABASE_URL must be a valid postgresql:// connection string.");
  } else if (
    isProd &&
    /postgres:postgres@localhost/i.test(dbUrl)
  ) {
    warnings.push("DATABASE_URL points to local default postgres:postgres credentials in production mode.");
  }

  const redisUrl = (env.REDIS_URL ?? "").trim();
  const redisConfigured = /^rediss?:\/\//i.test(redisUrl);
  if (!redisConfigured) {
    const msg = "REDIS_URL is not configured; rate limiting and distributed locks fall back to per-process memory.";
    if (isProd) warnings.push(msg);
  }

  const qdrantUrl = (env.QDRANT_URL ?? "").trim();
  const qdrantConfigured = /^https?:\/\//i.test(qdrantUrl);
  if (!qdrantConfigured && isProd) {
    warnings.push("QDRANT_URL is not configured; vector search will fall back to PostgreSQL lexical/JSON chunks.");
  } else if (isProd && qdrantUrl.startsWith("https://") && !(env.QDRANT_API_KEY ?? "").trim()) {
    warnings.push("QDRANT_URL uses HTTPS without QDRANT_API_KEY.");
  }

  const aiKeys = [
    env.GOOGLE_AI_API_KEY,
    env.OPENAI_API_KEY,
    env.ANTHROPIC_API_KEY,
    env.XAI_API_KEY,
    env.DEEPSEEK_API_KEY,
  ].some((k) => Boolean(k?.trim()));
  const ollamaEnabled = env.OLLAMA_ENABLED === "true" && env.OLLAMA_DISABLED !== "true";
  const aiProviderConfigured = aiKeys || ollamaEnabled;
  if (!aiProviderConfigured) {
    warnings.push("No external AI provider API key configured and OLLAMA_ENABLED is false.");
  }

  const appUrl = (env.NEXT_PUBLIC_APP_URL ?? "").trim();
  const appUrlHttpsInProd = !isProd || appUrl.startsWith("https://");
  if (isProd && !appUrl.startsWith("https://")) {
    warnings.push("NEXT_PUBLIC_APP_URL should use https:// in production.");
  }

  const cookieSecure =
    env.AUTH_COOKIE_SECURE?.trim().toLowerCase() === "true" ||
    (env.AUTH_COOKIE_SECURE?.trim().toLowerCase() !== "false" && appUrl.startsWith("https://"));

  const bgWorkerExternalized = env.DISABLE_BG_JOB_WORKER === "1";
  if (isProd && !bgWorkerExternalized) {
    warnings.push(
      "DISABLE_BG_JOB_WORKER is not '1'; serverless or multi-replica deployments should run dedicated worker instances.",
    );
  }

  return {
    valid: errors.length === 0,
    environment: nodeEnv,
    errors,
    warnings,
    checks: {
      jwtSecretConfigured: jwtConfigured,
      jwtSecretStrong: jwtStrong,
      databaseConfigured: dbConfigured,
      redisConfigured,
      qdrantConfigured,
      aiProviderConfigured,
      appUrlHttpsInProd,
      cookieSecure,
      bgWorkerExternalized,
    },
  };
}
