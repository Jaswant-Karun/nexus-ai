export interface UserAiPreferences {
  defaultChatModel: string;
  fallbackModel: string;
  defaultTemperature: number;
  maxTokens: number;
  enableStreaming: boolean;
}

export interface UserUiPreferences {
  theme: "dark" | "slate" | "system" | "light";
  streamAudio: boolean;
}

export interface UserGeneralPreferences {
  timezone: string;
  language: string;
}

export interface UserPreferences {
  ai: UserAiPreferences;
  ui: UserUiPreferences;
  general: UserGeneralPreferences;
}

export interface OrganizationGeneralPreferences {
  timezone: string;
  language: string;
}

export interface OrganizationStoragePreferences {
  vectorBackend: "pgvector" | "qdrant" | "pinecone" | "weaviate";
  chunkSize: number;
  chunkOverlap: number;
  autoReindex: boolean;
}

export interface OrganizationAgentsPreferences {
  maxConcurrency: number;
  consensusThreshold: number;
  autoFallback: boolean;
  sandboxIsolation: boolean;
}

export interface OrganizationSecurityPreferences {
  enforce2fa: boolean;
  enforceSso: boolean;
}

export interface OrganizationPreferences {
  general: OrganizationGeneralPreferences;
  storage: OrganizationStoragePreferences;
  agents: OrganizationAgentsPreferences;
  security: OrganizationSecurityPreferences;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  ai: {
    defaultChatModel: "auto",
    fallbackModel: "gemini-2.5-flash",
    defaultTemperature: 0.7,
    maxTokens: 4096,
    enableStreaming: true,
  },
  ui: {
    theme: "dark",
    streamAudio: true,
  },
  general: {
    timezone: "UTC",
    language: "en-US",
  },
};

export const DEFAULT_ORGANIZATION_PREFERENCES: OrganizationPreferences = {
  general: {
    timezone: "UTC",
    language: "en-US",
  },
  storage: {
    vectorBackend: "qdrant",
    chunkSize: 512,
    chunkOverlap: 64,
    autoReindex: true,
  },
  agents: {
    maxConcurrency: 4,
    consensusThreshold: 0.85,
    autoFallback: true,
    sandboxIsolation: true,
  },
  security: {
    enforce2fa: false,
    enforceSso: false,
  },
};

function asObj(val: unknown): Record<string, unknown> {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return {};
}

export function mergeUserPreferences(raw: unknown): UserPreferences {
  const root = asObj(raw);
  const ai = asObj(root.ai);
  const ui = asObj(root.ui);
  const general = asObj(root.general);

  return {
    ai: {
      defaultChatModel:
        typeof ai.defaultChatModel === "string" && ai.defaultChatModel.trim()
          ? ai.defaultChatModel.trim()
          : DEFAULT_USER_PREFERENCES.ai.defaultChatModel,
      fallbackModel:
        typeof ai.fallbackModel === "string" && ai.fallbackModel.trim()
          ? ai.fallbackModel.trim()
          : DEFAULT_USER_PREFERENCES.ai.fallbackModel,
      defaultTemperature:
        typeof ai.defaultTemperature === "number" && Number.isFinite(ai.defaultTemperature)
          ? ai.defaultTemperature
          : DEFAULT_USER_PREFERENCES.ai.defaultTemperature,
      maxTokens:
        typeof ai.maxTokens === "number" && Number.isFinite(ai.maxTokens)
          ? ai.maxTokens
          : DEFAULT_USER_PREFERENCES.ai.maxTokens,
      enableStreaming:
        typeof ai.enableStreaming === "boolean"
          ? ai.enableStreaming
          : DEFAULT_USER_PREFERENCES.ai.enableStreaming,
    },
    ui: {
      theme:
        ui.theme === "dark" || ui.theme === "slate" || ui.theme === "system" || ui.theme === "light"
          ? ui.theme
          : DEFAULT_USER_PREFERENCES.ui.theme,
      streamAudio:
        typeof ui.streamAudio === "boolean"
          ? ui.streamAudio
          : DEFAULT_USER_PREFERENCES.ui.streamAudio,
    },
    general: {
      timezone:
        typeof general.timezone === "string" && general.timezone.trim()
          ? general.timezone.trim()
          : DEFAULT_USER_PREFERENCES.general.timezone,
      language:
        typeof general.language === "string" && general.language.trim()
          ? general.language.trim()
          : DEFAULT_USER_PREFERENCES.general.language,
    },
  };
}

export function mergeOrganizationPreferences(raw: unknown): OrganizationPreferences {
  const root = asObj(raw);
  const general = asObj(root.general);
  const storage = asObj(root.storage);
  const agents = asObj(root.agents);
  const security = asObj(root.security);

  return {
    general: {
      timezone:
        typeof general.timezone === "string" && general.timezone.trim()
          ? general.timezone.trim()
          : DEFAULT_ORGANIZATION_PREFERENCES.general.timezone,
      language:
        typeof general.language === "string" && general.language.trim()
          ? general.language.trim()
          : DEFAULT_ORGANIZATION_PREFERENCES.general.language,
    },
    storage: {
      vectorBackend:
        storage.vectorBackend === "pgvector" ||
        storage.vectorBackend === "qdrant" ||
        storage.vectorBackend === "pinecone" ||
        storage.vectorBackend === "weaviate"
          ? storage.vectorBackend
          : DEFAULT_ORGANIZATION_PREFERENCES.storage.vectorBackend,
      chunkSize:
        typeof storage.chunkSize === "number" && Number.isFinite(storage.chunkSize)
          ? storage.chunkSize
          : DEFAULT_ORGANIZATION_PREFERENCES.storage.chunkSize,
      chunkOverlap:
        typeof storage.chunkOverlap === "number" && Number.isFinite(storage.chunkOverlap)
          ? storage.chunkOverlap
          : DEFAULT_ORGANIZATION_PREFERENCES.storage.chunkOverlap,
      autoReindex:
        typeof storage.autoReindex === "boolean"
          ? storage.autoReindex
          : DEFAULT_ORGANIZATION_PREFERENCES.storage.autoReindex,
    },
    agents: {
      maxConcurrency:
        typeof agents.maxConcurrency === "number" && Number.isFinite(agents.maxConcurrency)
          ? agents.maxConcurrency
          : DEFAULT_ORGANIZATION_PREFERENCES.agents.maxConcurrency,
      consensusThreshold:
        typeof agents.consensusThreshold === "number" && Number.isFinite(agents.consensusThreshold)
          ? agents.consensusThreshold
          : DEFAULT_ORGANIZATION_PREFERENCES.agents.consensusThreshold,
      autoFallback:
        typeof agents.autoFallback === "boolean"
          ? agents.autoFallback
          : DEFAULT_ORGANIZATION_PREFERENCES.agents.autoFallback,
      sandboxIsolation:
        typeof agents.sandboxIsolation === "boolean"
          ? agents.sandboxIsolation
          : DEFAULT_ORGANIZATION_PREFERENCES.agents.sandboxIsolation,
    },
    security: {
      enforce2fa:
        typeof security.enforce2fa === "boolean"
          ? security.enforce2fa
          : DEFAULT_ORGANIZATION_PREFERENCES.security.enforce2fa,
      enforceSso:
        typeof security.enforceSso === "boolean"
          ? security.enforceSso
          : DEFAULT_ORGANIZATION_PREFERENCES.security.enforceSso,
    },
  };
}

export function validateUserPreferencesPatch(
  body: unknown,
  current: UserPreferences,
): { ok: true; next: UserPreferences } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid JSON payload." };
  }
  const input = body as Record<string, unknown>;
  const next: UserPreferences = {
    ai: { ...current.ai },
    ui: { ...current.ui },
    general: { ...current.general },
  };

  if (input.ai !== undefined) {
    if (!input.ai || typeof input.ai !== "object" || Array.isArray(input.ai)) {
      return { ok: false, error: "Invalid ai preferences object." };
    }
    const ai = input.ai as Record<string, unknown>;
    if (ai.defaultChatModel !== undefined) {
      if (typeof ai.defaultChatModel !== "string" || !ai.defaultChatModel.trim() || ai.defaultChatModel.length > 100) {
        return { ok: false, error: "defaultChatModel must be a non-empty string (<= 100 chars)." };
      }
      next.ai.defaultChatModel = ai.defaultChatModel.trim();
    }
    if (ai.fallbackModel !== undefined) {
      if (typeof ai.fallbackModel !== "string" || !ai.fallbackModel.trim() || ai.fallbackModel.length > 100) {
        return { ok: false, error: "fallbackModel must be a non-empty string (<= 100 chars)." };
      }
      next.ai.fallbackModel = ai.fallbackModel.trim();
    }
    if (ai.defaultTemperature !== undefined) {
      if (typeof ai.defaultTemperature !== "number" || !Number.isFinite(ai.defaultTemperature) || ai.defaultTemperature < 0 || ai.defaultTemperature > 2) {
        return { ok: false, error: "defaultTemperature must be between 0 and 2." };
      }
      next.ai.defaultTemperature = Number(ai.defaultTemperature.toFixed(2));
    }
    if (ai.maxTokens !== undefined) {
      if (typeof ai.maxTokens !== "number" || !Number.isInteger(ai.maxTokens) || ai.maxTokens < 64 || ai.maxTokens > 32768) {
        return { ok: false, error: "maxTokens must be an integer between 64 and 32768." };
      }
      next.ai.maxTokens = ai.maxTokens;
    }
    if (ai.enableStreaming !== undefined) {
      if (typeof ai.enableStreaming !== "boolean") {
        return { ok: false, error: "enableStreaming must be a boolean." };
      }
      next.ai.enableStreaming = ai.enableStreaming;
    }
  }

  if (input.ui !== undefined) {
    if (!input.ui || typeof input.ui !== "object" || Array.isArray(input.ui)) {
      return { ok: false, error: "Invalid ui preferences object." };
    }
    const ui = input.ui as Record<string, unknown>;
    if (ui.theme !== undefined) {
      if (ui.theme !== "dark" && ui.theme !== "slate" && ui.theme !== "system" && ui.theme !== "light") {
        return { ok: false, error: "theme must be one of dark, slate, system, light." };
      }
      next.ui.theme = ui.theme;
    }
    if (ui.streamAudio !== undefined) {
      if (typeof ui.streamAudio !== "boolean") {
        return { ok: false, error: "streamAudio must be a boolean." };
      }
      next.ui.streamAudio = ui.streamAudio;
    }
  }

  if (input.general !== undefined) {
    if (!input.general || typeof input.general !== "object" || Array.isArray(input.general)) {
      return { ok: false, error: "Invalid general preferences object." };
    }
    const general = input.general as Record<string, unknown>;
    if (general.timezone !== undefined) {
      if (typeof general.timezone !== "string" || !general.timezone.trim() || general.timezone.length > 64) {
        return { ok: false, error: "timezone must be a non-empty string." };
      }
      next.general.timezone = general.timezone.trim();
    }
    if (general.language !== undefined) {
      if (typeof general.language !== "string" || !general.language.trim() || general.language.length > 20) {
        return { ok: false, error: "language must be a non-empty string." };
      }
      next.general.language = general.language.trim();
    }
  }

  return { ok: true, next };
}

export function validateOrganizationSettingsPatch(
  body: unknown,
  current: OrganizationPreferences,
):
  | {
      ok: true;
      nextPreferences: OrganizationPreferences;
      name?: string;
      slug?: string;
    }
  | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Invalid JSON payload." };
  }
  const input = body as Record<string, unknown>;
  const next: OrganizationPreferences = {
    general: { ...current.general },
    storage: { ...current.storage },
    agents: { ...current.agents },
    security: { ...current.security },
  };

  let name: string | undefined;
  let slug: string | undefined;

  if (input.name !== undefined) {
    if (typeof input.name !== "string" || input.name.trim().length < 2 || input.name.trim().length > 100) {
      return { ok: false, error: "Organization name must be 2-100 characters." };
    }
    name = input.name.trim();
  }

  if (input.slug !== undefined) {
    if (typeof input.slug !== "string" || !/^[a-z0-9-]{2,64}$/.test(input.slug.trim())) {
      return { ok: false, error: "Organization slug must match ^[a-z0-9-]{2,64}$." };
    }
    slug = input.slug.trim();
  }

  if (input.general !== undefined) {
    if (!input.general || typeof input.general !== "object" || Array.isArray(input.general)) {
      return { ok: false, error: "Invalid general settings object." };
    }
    const g = input.general as Record<string, unknown>;
    if (g.timezone !== undefined) {
      if (typeof g.timezone !== "string" || !g.timezone.trim() || g.timezone.length > 64) {
        return { ok: false, error: "timezone must be a valid string." };
      }
      next.general.timezone = g.timezone.trim();
    }
    if (g.language !== undefined) {
      if (typeof g.language !== "string" || !g.language.trim() || g.language.length > 20) {
        return { ok: false, error: "language must be a valid string." };
      }
      next.general.language = g.language.trim();
    }
  }

  if (input.storage !== undefined) {
    if (!input.storage || typeof input.storage !== "object" || Array.isArray(input.storage)) {
      return { ok: false, error: "Invalid storage settings object." };
    }
    const s = input.storage as Record<string, unknown>;
    if (s.vectorBackend !== undefined) {
      if (
        s.vectorBackend !== "pgvector" &&
        s.vectorBackend !== "qdrant" &&
        s.vectorBackend !== "pinecone" &&
        s.vectorBackend !== "weaviate"
      ) {
        return { ok: false, error: "Unsupported vectorBackend." };
      }
      next.storage.vectorBackend = s.vectorBackend;
    }
    if (s.chunkSize !== undefined) {
      if (typeof s.chunkSize !== "number" || !Number.isInteger(s.chunkSize) || s.chunkSize < 128 || s.chunkSize > 4096) {
        return { ok: false, error: "chunkSize must be an integer between 128 and 4096." };
      }
      next.storage.chunkSize = s.chunkSize;
    }
    if (s.chunkOverlap !== undefined) {
      if (typeof s.chunkOverlap !== "number" || !Number.isInteger(s.chunkOverlap) || s.chunkOverlap < 0 || s.chunkOverlap > 1024) {
        return { ok: false, error: "chunkOverlap must be an integer between 0 and 1024." };
      }
      next.storage.chunkOverlap = s.chunkOverlap;
    }
    if (s.autoReindex !== undefined) {
      if (typeof s.autoReindex !== "boolean") {
        return { ok: false, error: "autoReindex must be a boolean." };
      }
      next.storage.autoReindex = s.autoReindex;
    }
  }

  if (input.agents !== undefined) {
    if (!input.agents || typeof input.agents !== "object" || Array.isArray(input.agents)) {
      return { ok: false, error: "Invalid agents settings object." };
    }
    const a = input.agents as Record<string, unknown>;
    if (a.maxConcurrency !== undefined) {
      if (typeof a.maxConcurrency !== "number" || !Number.isInteger(a.maxConcurrency) || a.maxConcurrency < 1 || a.maxConcurrency > 64) {
        return { ok: false, error: "maxConcurrency must be an integer between 1 and 64." };
      }
      next.agents.maxConcurrency = a.maxConcurrency;
    }
    if (a.consensusThreshold !== undefined) {
      if (typeof a.consensusThreshold !== "number" || !Number.isFinite(a.consensusThreshold) || a.consensusThreshold < 0.5 || a.consensusThreshold > 1) {
        return { ok: false, error: "consensusThreshold must be between 0.5 and 1.0." };
      }
      next.agents.consensusThreshold = Number(a.consensusThreshold.toFixed(2));
    }
    if (a.autoFallback !== undefined) {
      if (typeof a.autoFallback !== "boolean") {
        return { ok: false, error: "autoFallback must be a boolean." };
      }
      next.agents.autoFallback = a.autoFallback;
    }
    if (a.sandboxIsolation !== undefined) {
      if (typeof a.sandboxIsolation !== "boolean") {
        return { ok: false, error: "sandboxIsolation must be a boolean." };
      }
      next.agents.sandboxIsolation = a.sandboxIsolation;
    }
  }

  if (input.security !== undefined) {
    if (!input.security || typeof input.security !== "object" || Array.isArray(input.security)) {
      return { ok: false, error: "Invalid security settings object." };
    }
    const sec = input.security as Record<string, unknown>;
    if (sec.enforce2fa !== undefined) {
      if (typeof sec.enforce2fa !== "boolean") {
        return { ok: false, error: "enforce2fa must be a boolean." };
      }
      next.security.enforce2fa = sec.enforce2fa;
    }
    if (sec.enforceSso !== undefined) {
      if (typeof sec.enforceSso !== "boolean") {
        return { ok: false, error: "enforceSso must be a boolean." };
      }
      next.security.enforceSso = sec.enforceSso;
    }
  }

  return { ok: true, nextPreferences: next, name, slug };
}
