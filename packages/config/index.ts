export interface AppConfig {
  env: "development" | "staging" | "production" | "test";
  port: number;
  apiGatewayUrl: string;
  aiServiceUrl: string;
  databaseUrl: string;
  redisUrl: string;
  qdrantUrl: string;
  jwtSecret: string;
  googleAiApiKey?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
  xaiApiKey?: string;
  deepseekApiKey?: string;
}

export function loadConfig(): AppConfig {
  return {
    env: (process.env.NODE_ENV as AppConfig["env"]) || "development",
    port: Number.parseInt(process.env.PORT || "3000", 10),
    apiGatewayUrl:
      process.env.API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      process.env.NEXT_PUBLIC_API_GATEWAY_URL ||
      "http://localhost:8000",
    aiServiceUrl:
      process.env.AI_SERVICE_URL ||
      process.env.NEXT_PUBLIC_AI_SERVICE_URL ||
      "http://localhost:8001",
    databaseUrl:
      process.env.DATABASE_URL ||
      process.env.POSTGRES_URL ||
      "postgresql://postgres:postgres@localhost:5432/nexus_ai",
    redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
    qdrantUrl: process.env.QDRANT_URL || "http://localhost:6333",
    jwtSecret: process.env.JWT_SECRET || "nexus-dev-jwt-secret-change-in-production",
    googleAiApiKey: process.env.GOOGLE_AI_API_KEY,
    openaiApiKey: process.env.OPENAI_API_KEY,
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    xaiApiKey: process.env.XAI_API_KEY,
    deepseekApiKey: process.env.DEEPSEEK_API_KEY,
  };
}

export const config = loadConfig();
