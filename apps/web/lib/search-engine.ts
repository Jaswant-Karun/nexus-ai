import { prisma } from "@/lib/prisma";
import { logSecurityEvent } from "@/lib/audit";
import { chat as nexusComplete } from "@/lib/ai/nexus";
import { searchKnowledgeDocuments } from "@/lib/document-pipeline";
import { searchMemoriesSemanticHybrid } from "@/lib/memory-service";
import { listAndSearchEntities } from "@/lib/knowledge-graph-service";

export type SearchMode = "all" | "workspace" | "external" | "semantic";
export type DateRangeFilter = "all" | "24h" | "7d" | "30d" | "1y";
export type ResearchDepth = "brief" | "standard" | "deep";

export class SearchEngineError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "SEARCH_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface SearchRequestInput {
  query: string;
  mode?: SearchMode;
  provider?: string;
  topK?: number;
  dateRange?: DateRangeFilter;
  allowedDomains?: string[];
  blockedDomains?: string[];
  timeoutMs?: number;
}

export interface NormalizedSearchResult {
  id: string;
  citationIndex: number;
  sourceType: "external" | "document" | "memory" | "knowledge_graph" | "project" | "workflow";
  title: string;
  url: string;
  canonicalUrl: string;
  domain: string;
  snippet: string;
  publishedAt: string | null;
  author: string | null;
  provider: string;
  rawScore: number;
  relevanceScore: number;
  metadataStatus: "complete" | "partial";
  metadataMissing: string[];
}

export interface EvidenceClaim {
  claimId: string;
  citationIndex: number;
  sourceId: string;
  sourceTitle: string;
  sourceUrl: string;
  domain: string;
  publishedAt: string | null;
  quote: string;
  relevanceScore: number;
  matchedTerms: string[];
}

export interface ProviderAttemptStatus {
  provider: string;
  status: "ok" | "timeout" | "unavailable" | "unconfigured" | "error";
  latencyMs: number;
  resultCount: number;
  error?: string;
}

export interface SearchExecutionResponse {
  query: string;
  mode: SearchMode;
  providerUsed: string | null;
  providerStatus: "ok" | "unconfigured" | "unavailable" | "timeout" | "workspace_only";
  attempts: ProviderAttemptStatus[];
  results: NormalizedSearchResult[];
  evidence: EvidenceClaim[];
  duplicatesRemoved: number;
  invalidUrlsRejected: number;
  latencyMs: number;
  warning?: string;
}

export interface GroundedFact {
  statement: string;
  citationIndices: number[];
  sources: Array<{ index: number; title: string; url: string; domain: string; publishedAt: string | null }>;
}

export interface ResearchReportResponse {
  topic: string;
  depth: ResearchDepth;
  mode: SearchMode;
  summary: string;
  retrievedFacts: GroundedFact[];
  assumptions: string[];
  modelAnalysis: {
    synthesis: string;
    gaps: string[];
    followUps: string[];
    analysisMode: "llm" | "extractive_fallback";
    modelUsed?: string;
    providerUsed?: string;
  };
  citations: NormalizedSearchResult[];
  evidence: EvidenceClaim[];
  providerStatus: SearchExecutionResponse["providerStatus"];
  providerAttempts: ProviderAttemptStatus[];
  duplicatesRemoved: number;
  invalidUrlsRejected: number;
  latencyMs: number;
}

interface RawExternalResult {
  title?: unknown;
  url?: unknown;
  snippet?: unknown;
  content?: unknown;
  publishedAt?: unknown;
  published_at?: unknown;
  publishedDate?: unknown;
  date?: unknown;
  author?: unknown;
  score?: unknown;
}

export type ExternalSearchAdapterFn = (
  params: {
    query: string;
    topK: number;
    dateRange: DateRangeFilter;
    allowedDomains: string[];
    blockedDomains: string[];
    timeoutMs: number;
  },
) => Promise<RawExternalResult[]>;

const customAdapters = new Map<string, ExternalSearchAdapterFn>();

export function registerExternalSearchProvider(name: string, fn: ExternalSearchAdapterFn): void {
  customAdapters.set(name.trim().toLowerCase(), fn);
}

export function unregisterExternalSearchProvider(name: string): void {
  customAdapters.delete(name.trim().toLowerCase());
}

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "ref",
]);

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^\.+/, "").replace(/^www\./, "");
}

export function validateExternalUrl(
  rawUrl: unknown,
): { url: string; canonicalUrl: string; domain: string } | null {
  if (typeof rawUrl !== "string") return null;
  const candidate = rawUrl.trim();
  if (!candidate || /^(#|javascript:|data:|vbscript:|mailto:)/i.test(candidate)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || (!host.includes(".") && host !== "localhost")) {
    return null;
  }

  const domain = host.replace(/^www\./, "");
  const cleanSearch = new URLSearchParams();
  parsed.searchParams.forEach((value, key) => {
    if (!TRACKING_PARAMS.has(key.toLowerCase())) {
      cleanSearch.append(key, value);
    }
  });
  const normPath = parsed.pathname.replace(/\/+$/, "") || "/";
  const queryPart = cleanSearch.toString();
  const canonicalUrl = `${parsed.protocol}//${domain}${normPath}${queryPart ? `?${queryPart}` : ""}`;

  return { url: candidate, canonicalUrl, domain };
}

function cleanText(raw: unknown, maxLen = 1000): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function extractPublishedAt(raw: RawExternalResult): string | null {
  for (const val of [raw.publishedAt, raw.published_at, raw.publishedDate, raw.date]) {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed && !/^(unknown|n\/a|none|null|today)$/i.test(trimmed)) {
        return trimmed.slice(0, 64);
      }
    }
  }
  return null;
}

function tokenizeTerms(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2),
    ),
  );
}

function computeRelevanceScore(
  queryTerms: string[],
  title: string,
  snippet: string,
  rawScore: number,
  hasPublishedAt: boolean,
): number {
  if (queryTerms.length === 0) {
    return Number(Math.min(Math.max(rawScore, 0), 1).toFixed(4));
  }
  const titleLower = title.toLowerCase();
  const snippetLower = snippet.toLowerCase();
  const titleHits = queryTerms.filter((t) => titleLower.includes(t)).length;
  const snippetHits = queryTerms.filter((t) => snippetLower.includes(t)).length;

  const termScore = (titleHits / queryTerms.length) * 0.45 + (snippetHits / queryTerms.length) * 0.35;
  const upstream = Math.min(Math.max(rawScore, 0), 1) * 0.17;
  const metaBonus = hasPublishedAt ? 0.03 : 0;
  return Number(Math.min(1, termScore + upstream + metaBonus).toFixed(4));
}

export function validateSearchRequest(raw: Partial<SearchRequestInput>): {
  query: string;
  mode: SearchMode;
  provider: string;
  topK: number;
  dateRange: DateRangeFilter;
  allowedDomains: string[];
  blockedDomains: string[];
  timeoutMs: number;
} {
  const query = typeof raw.query === "string" ? raw.query.replace(/[\u0000-\u001f\u007f]/g, " ").trim() : "";
  if (query.length < 2 || query.length > 500) {
    throw new SearchEngineError("Search query must be between 2 and 500 characters.", 400, "INVALID_QUERY");
  }

  const allowedModes: Set<SearchMode> = new Set(["all", "workspace", "external", "semantic"]);
  const mode: SearchMode = raw.mode && allowedModes.has(raw.mode) ? raw.mode : "all";

  const allowedRanges: Set<DateRangeFilter> = new Set(["all", "24h", "7d", "30d", "1y"]);
  const dateRange: DateRangeFilter = raw.dateRange && allowedRanges.has(raw.dateRange) ? raw.dateRange : "all";

  const topK =
    typeof raw.topK === "number" && Number.isFinite(raw.topK)
      ? Math.max(1, Math.min(25, Math.round(raw.topK)))
      : 8;

  const domainRe = /^[a-z0-9.-]+\.[a-z]{2,}$/;
  const allowedDomains = (Array.isArray(raw.allowedDomains) ? raw.allowedDomains : [])
    .map(normalizeDomain)
    .filter((d) => domainRe.test(d))
    .slice(0, 15);
  const blockedDomains = (Array.isArray(raw.blockedDomains) ? raw.blockedDomains : [])
    .map(normalizeDomain)
    .filter((d) => domainRe.test(d))
    .slice(0, 15);

  const envTimeoutSec = Number(process.env.SEARCH_TIMEOUT_S ?? "10");
  const defaultTimeout = Number.isFinite(envTimeoutSec) && envTimeoutSec > 0 ? envTimeoutSec * 1000 : 10_000;
  const timeoutMs =
    typeof raw.timeoutMs === "number" && Number.isFinite(raw.timeoutMs)
      ? Math.max(500, Math.min(45_000, raw.timeoutMs))
      : defaultTimeout;

  return {
    query,
    mode,
    provider: typeof raw.provider === "string" && raw.provider.trim() ? raw.provider.trim().toLowerCase() : "auto",
    topK,
    dateRange,
    allowedDomains,
    blockedDomains,
    timeoutMs,
  };
}

const tavilyAdapter: ExternalSearchAdapterFn = async ({
  query,
  topK,
  dateRange,
  allowedDomains,
  blockedDomains,
  timeoutMs,
}) => {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) throw new Error("UNCONFIGURED:TAVILY_API_KEY missing");

  const daysMap: Record<string, number> = { "24h": 1, "7d": 7, "30d": 30, "1y": 365 };
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: topK,
      search_depth: topK > 6 ? "advanced" : "basic",
      include_answer: false,
      ...(allowedDomains.length > 0 ? { include_domains: allowedDomains } : {}),
      ...(blockedDomains.length > 0 ? { exclude_domains: blockedDomains } : {}),
      ...(daysMap[dateRange] ? { days: daysMap[dateRange] } : {}),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const data = (await res.json()) as { results?: RawExternalResult[] };
  return Array.isArray(data.results) ? data.results : [];
};

const serperAdapter: ExternalSearchAdapterFn = async ({ query, topK, dateRange, allowedDomains, timeoutMs }) => {
  const apiKey = process.env.SERPER_API_KEY?.trim();
  if (!apiKey) throw new Error("UNCONFIGURED:SERPER_API_KEY missing");

  const q = allowedDomains.length > 0 ? `${query} (${allowedDomains.slice(0, 4).map((d) => `site:${d}`).join(" OR ")})` : query;
  const tbsMap: Record<string, string> = { "24h": "qdr:d", "7d": "qdr:w", "30d": "qdr:m", "1y": "qdr:y" };

  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ q, num: topK, ...(tbsMap[dateRange] ? { tbs: tbsMap[dateRange] } : {}) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Serper HTTP ${res.status}`);
  const data = (await res.json()) as { organic?: Array<Record<string, unknown>> };
  return (data.organic ?? []).map((item, idx) => ({
    title: item.title,
    url: item.link ?? item.url,
    snippet: item.snippet,
    publishedAt: item.date,
    score: Math.max(0.3, 1 - idx * 0.06),
  }));
};

const braveAdapter: ExternalSearchAdapterFn = async ({ query, topK, dateRange, timeoutMs }) => {
  const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
  if (!apiKey) throw new Error("UNCONFIGURED:BRAVE_SEARCH_API_KEY missing");

  const freshness: Record<string, string> = { "24h": "pd", "7d": "pw", "30d": "pm", "1y": "py" };
  const qs = new URLSearchParams({ q: query, count: String(topK) });
  if (freshness[dateRange]) qs.set("freshness", freshness[dateRange]);

  const res = await fetch(`https://api.search.brave.com/res/v1/web/search?${qs}`, {
    headers: { Accept: "application/json", "X-Subscription-Token": apiKey },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Brave Search HTTP ${res.status}`);
  const data = (await res.json()) as { web?: { results?: Array<Record<string, unknown>> } };
  return (data.web?.results ?? []).map((item, idx) => ({
    title: item.title,
    url: item.url,
    snippet: item.description ?? item.snippet,
    publishedAt: item.page_age ?? item.age,
    score: Math.max(0.3, 1 - idx * 0.06),
  }));
};

const searxngAdapter: ExternalSearchAdapterFn = async ({ query, topK, dateRange, timeoutMs }) => {
  const baseUrl = process.env.SEARXNG_URL?.trim().replace(/\/$/, "");
  if (!baseUrl) throw new Error("UNCONFIGURED:SEARXNG_URL missing");

  const timeMap: Record<string, string> = { "24h": "day", "7d": "week", "30d": "month", "1y": "year" };
  const qs = new URLSearchParams({ q: query, format: "json" });
  if (timeMap[dateRange]) qs.set("time_range", timeMap[dateRange]);

  const res = await fetch(`${baseUrl}/search?${qs}`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`SearXNG HTTP ${res.status}`);
  const data = (await res.json()) as { results?: RawExternalResult[] };
  return (data.results ?? []).slice(0, topK);
};

const BUILTIN_ADAPTERS: Record<string, ExternalSearchAdapterFn> = {
  tavily: tavilyAdapter,
  serper: serperAdapter,
  brave: braveAdapter,
  searxng: searxngAdapter,
};

function getProviderOrder(requestedProvider: string): string[] {
  if (requestedProvider !== "auto") return [requestedProvider];
  const primary = process.env.SEARCH_PROVIDER?.trim().toLowerCase();
  const fallbacks = (process.env.SEARCH_FALLBACK_PROVIDERS ?? "tavily,serper,brave,searxng")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const order: string[] = [];
  if (primary && primary !== "auto") order.push(primary);
  for (const name of [...customAdapters.keys(), ...fallbacks]) {
    if (!order.includes(name)) order.push(name);
  }
  return order;
}

export function extractEvidenceClaims(query: string, results: NormalizedSearchResult[], maxClaims = 10): EvidenceClaim[] {
  const terms = tokenizeTerms(query);
  const claims: EvidenceClaim[] = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const sentences = r.snippet
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 18);
    const candidates = sentences.length > 0 ? sentences : r.snippet.length >= 10 ? [r.snippet] : [];
    if (candidates.length === 0) continue;

    let best = candidates[0];
    let bestHits = -1;
    for (const sent of candidates) {
      const low = sent.toLowerCase();
      const hits = terms.filter((t) => low.includes(t)).length;
      if (hits > bestHits) {
        best = sent;
        bestHits = hits;
      }
    }

    const bestLower = best.toLowerCase();
    const matchedTerms = terms.filter((t) => bestLower.includes(t)).slice(0, 8);
    claims.push({
      claimId: `ev_${i + 1}`,
      citationIndex: r.citationIndex || i + 1,
      sourceId: r.id,
      sourceTitle: r.title,
      sourceUrl: r.url,
      domain: r.domain,
      publishedAt: r.publishedAt,
      quote: best.slice(0, 360),
      relevanceScore: r.relevanceScore,
      matchedTerms,
    });
    if (claims.length >= maxClaims) break;
  }

  return claims;
}

async function runExternalAdapterChain(params: {
  query: string;
  provider: string;
  topK: number;
  dateRange: DateRangeFilter;
  allowedDomains: string[];
  blockedDomains: string[];
  timeoutMs: number;
}): Promise<{
  providerUsed: string | null;
  providerStatus: "ok" | "unconfigured" | "unavailable" | "timeout";
  attempts: ProviderAttemptStatus[];
  results: NormalizedSearchResult[];
  duplicatesRemoved: number;
  invalidUrlsRejected: number;
  warning?: string;
}> {
  const providers = getProviderOrder(params.provider);
  const attempts: ProviderAttemptStatus[] = [];
  const terms = tokenizeTerms(params.query);
  let hadTimeout = false;
  let hadUnavailable = false;

  for (const providerName of providers) {
    const adapter = customAdapters.get(providerName) ?? BUILTIN_ADAPTERS[providerName];
    if (!adapter) {
      attempts.push({
        provider: providerName,
        status: "error",
        latencyMs: 0,
        resultCount: 0,
        error: `Unknown search provider '${providerName}'`,
      });
      continue;
    }

    const pStart = Date.now();
    try {
      const rawItems = await adapter(params);
      const seenUrls = new Set<string>();
      const seenFp = new Set<string>();
      let duplicatesRemoved = 0;
      let invalidUrlsRejected = 0;
      const accepted: NormalizedSearchResult[] = [];

      for (let idx = 0; idx < rawItems.length; idx++) {
        const raw = rawItems[idx];
        const parsedUrl = validateExternalUrl(raw.url);
        if (!parsedUrl) {
          invalidUrlsRejected++;
          continue;
        }

        if (
          params.allowedDomains.length > 0 &&
          !params.allowedDomains.some((d) => parsedUrl.domain === d || parsedUrl.domain.endsWith(`.${d}`))
        ) {
          continue;
        }
        if (
          params.blockedDomains.length > 0 &&
          params.blockedDomains.some((d) => parsedUrl.domain === d || parsedUrl.domain.endsWith(`.${d}`))
        ) {
          continue;
        }

        const title = cleanText(raw.title, 240) || parsedUrl.domain;
        const snippet = cleanText(raw.snippet ?? raw.content ?? "", 1000) || title;
        const fp = `${parsedUrl.domain}:${title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 64)}`;

        if (seenUrls.has(parsedUrl.canonicalUrl) || seenFp.has(fp)) {
          duplicatesRemoved++;
          continue;
        }
        seenUrls.add(parsedUrl.canonicalUrl);
        seenFp.add(fp);

        const publishedAt = extractPublishedAt(raw);
        const author = cleanText(raw.author, 120) || null;
        const missing: string[] = [];
        if (!publishedAt) missing.push("publishedAt");
        if (!author) missing.push("author");

        const rawScore = typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : 0.6;
        const relevanceScore = computeRelevanceScore(terms, title, snippet, rawScore, Boolean(publishedAt));

        accepted.push({
          id: `ext_${providerName}_${idx + 1}`,
          citationIndex: 0,
          sourceType: "external",
          title,
          url: parsedUrl.url,
          canonicalUrl: parsedUrl.canonicalUrl,
          domain: parsedUrl.domain,
          snippet,
          publishedAt,
          author,
          provider: providerName,
          rawScore: Number(Math.min(Math.max(rawScore, 0), 1).toFixed(4)),
          relevanceScore,
          metadataStatus: missing.length === 0 ? "complete" : "partial",
          metadataMissing: missing,
        });
      }

      accepted.sort((a, b) => b.relevanceScore - a.relevanceScore);
      const sliced = accepted.slice(0, params.topK);

      attempts.push({
        provider: providerName,
        status: "ok",
        latencyMs: Date.now() - pStart,
        resultCount: sliced.length,
      });

      return {
        providerUsed: providerName,
        providerStatus: "ok",
        attempts,
        results: sliced,
        duplicatesRemoved,
        invalidUrlsRejected,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const latencyMs = Date.now() - pStart;
      if (msg.startsWith("UNCONFIGURED:")) {
        attempts.push({
          provider: providerName,
          status: "unconfigured",
          latencyMs,
          resultCount: 0,
          error: msg.replace("UNCONFIGURED:", ""),
        });
      } else if (/timeout|abort|timed out/i.test(msg)) {
        hadTimeout = true;
        attempts.push({
          provider: providerName,
          status: "timeout",
          latencyMs,
          resultCount: 0,
          error: msg,
        });
      } else {
        hadUnavailable = true;
        attempts.push({
          provider: providerName,
          status: "unavailable",
          latencyMs,
          resultCount: 0,
          error: msg,
        });
      }
    }
  }

  const status: "unconfigured" | "unavailable" | "timeout" =
    hadTimeout && !hadUnavailable ? "timeout" : hadUnavailable || hadTimeout ? "unavailable" : "unconfigured";

  const warning =
    status === "unconfigured"
      ? "External web search is not configured (set TAVILY_API_KEY, SERPER_API_KEY, BRAVE_SEARCH_API_KEY, or SEARXNG_URL)."
      : "External web search providers timed out or were unavailable.";

  return {
    providerUsed: null,
    providerStatus: status,
    attempts,
    results: [],
    duplicatesRemoved: 0,
    invalidUrlsRejected: 0,
    warning,
  };
}

async function gatherWorkspaceResults(params: {
  query: string;
  userId: string;
  organizationId: string;
  topK: number;
}): Promise<NormalizedSearchResult[]> {
  const terms = tokenizeTerms(params.query);
  const out: NormalizedSearchResult[] = [];

  const [docSearch, memHits, kgHits, projects, workflows] = await Promise.all([
    searchKnowledgeDocuments({
      query: params.query,
      organizationId: params.organizationId,
      mode: "hybrid",
      topK: Math.min(params.topK, 6),
      minScore: 0.14,
      rerank: false,
    }).catch(() => ({ hits: [] })),
    searchMemoriesSemanticHybrid({
      userId: params.userId,
      organizationId: params.organizationId,
      query: params.query,
      limit: 4,
    }).catch(() => []),
    listAndSearchEntities({
      userId: params.userId,
      organizationId: params.organizationId,
      query: params.query,
      limit: 4,
    }).catch(() => []),
    prisma.project
      .findMany({
        where: {
          organizationId: params.organizationId,
          OR: [{ ownerId: params.userId }, { members: { some: { userId: params.userId } } }],
          AND: [
            {
              OR: [
                { name: { contains: params.query, mode: "insensitive" } },
                { description: { contains: params.query, mode: "insensitive" } },
              ],
            },
          ],
        },
        take: 4,
        select: { id: true, name: true, description: true, updatedAt: true },
      })
      .catch(() => []),
    prisma.workflow
      .findMany({
        where: {
          organizationId: params.organizationId,
          OR: [
            { name: { contains: params.query, mode: "insensitive" } },
            { description: { contains: params.query, mode: "insensitive" } },
          ],
        },
        take: 4,
        select: { id: true, name: true, description: true, updatedAt: true },
      })
      .catch(() => []),
  ]);

  for (const hit of docSearch.hits) {
    const extCheck = hit.sourceUrl ? validateExternalUrl(hit.sourceUrl) : null;
    const snippet = cleanText(hit.text, 650);
    out.push({
      id: `doc_${hit.chunkId}`,
      citationIndex: 0,
      sourceType: "document",
      title: `${hit.title} (chunk #${hit.chunkIndex})`,
      url: extCheck?.url ?? `/knowledge`,
      canonicalUrl: extCheck?.canonicalUrl ?? `workspace://knowledge/${hit.documentId}#${hit.chunkIndex}`,
      domain: extCheck?.domain ?? "workspace.local",
      snippet,
      publishedAt: null,
      author: null,
      provider: hit.semanticScore > 0 ? "qdrant_rag" : "postgres_rag",
      rawScore: hit.score,
      relevanceScore: computeRelevanceScore(terms, hit.title, snippet, hit.score, false),
      metadataStatus: "partial",
      metadataMissing: ["publishedAt", "author"],
    });
  }

  for (const m of memHits) {
    const snippet = cleanText(m.content, 500);
    out.push({
      id: `mem_${m.id}`,
      citationIndex: 0,
      sourceType: "memory",
      title: `Workspace Memory (${m.scope})`,
      url: "/memory",
      canonicalUrl: `workspace://memory/${m.id}`,
      domain: "workspace.local",
      snippet,
      publishedAt: m.createdAt.toISOString(),
      author: null,
      provider: "memory_core",
      rawScore: Math.min(1, m.importance / 10),
      relevanceScore: computeRelevanceScore(terms, m.scope, snippet, m.importance / 10, true),
      metadataStatus: "partial",
      metadataMissing: ["author"],
    });
  }

  for (const ent of kgHits) {
    const snippet = cleanText(`Entity ${ent.label} (${ent.category}) — source: ${ent.source}`, 400);
    out.push({
      id: `kg_${ent.id}`,
      citationIndex: 0,
      sourceType: "knowledge_graph",
      title: `${ent.label} [${ent.category}]`,
      url: "/knowledge-graph",
      canonicalUrl: `workspace://kg/${ent.id}`,
      domain: "workspace.local",
      snippet,
      publishedAt: ent.updatedAt.toISOString(),
      author: ent.source,
      provider: "knowledge_graph",
      rawScore: ent.confidence,
      relevanceScore: computeRelevanceScore(terms, ent.label, snippet, ent.confidence, true),
      metadataStatus: "complete",
      metadataMissing: [],
    });
  }

  for (const p of projects) {
    const snippet = cleanText(p.description || p.name, 400);
    out.push({
      id: `proj_${p.id}`,
      citationIndex: 0,
      sourceType: "project",
      title: p.name,
      url: `/projects/${p.id}`,
      canonicalUrl: `workspace://projects/${p.id}`,
      domain: "workspace.local",
      snippet,
      publishedAt: p.updatedAt.toISOString(),
      author: null,
      provider: "workspace_projects",
      rawScore: 0.72,
      relevanceScore: computeRelevanceScore(terms, p.name, snippet, 0.72, true),
      metadataStatus: "partial",
      metadataMissing: ["author"],
    });
  }

  for (const wf of workflows) {
    const snippet = cleanText(wf.description || wf.name, 400);
    out.push({
      id: `wf_${wf.id}`,
      citationIndex: 0,
      sourceType: "workflow",
      title: wf.name,
      url: `/workflows/${wf.id}`,
      canonicalUrl: `workspace://workflows/${wf.id}`,
      domain: "workspace.local",
      snippet,
      publishedAt: wf.updatedAt.toISOString(),
      author: null,
      provider: "workspace_workflows",
      rawScore: 0.7,
      relevanceScore: computeRelevanceScore(terms, wf.name, snippet, 0.7, true),
      metadataStatus: "partial",
      metadataMissing: ["author"],
    });
  }

  return out;
}

export async function executeUnifiedSearch(params: {
  input: Partial<SearchRequestInput>;
  userId: string;
  organizationId: string;
  kind?: "search" | "research";
}): Promise<SearchExecutionResponse> {
  const started = Date.now();
  const req = validateSearchRequest(params.input);

  let extOutcome: Awaited<ReturnType<typeof runExternalAdapterChain>> | null = null;
  let workspaceItems: NormalizedSearchResult[] = [];

  if (req.mode === "external" || req.mode === "all") {
    extOutcome = await runExternalAdapterChain(req);
  }

  if (req.mode !== "external") {
    workspaceItems = await gatherWorkspaceResults({
      query: req.query,
      userId: params.userId,
      organizationId: params.organizationId,
      topK: req.topK,
    });
  }

  if (req.mode === "external" && extOutcome && extOutcome.providerStatus !== "ok") {
    const statusCode = extOutcome.providerStatus === "timeout" ? 504 : 503;
    await recordSearchUsage({
      userId: params.userId,
      organizationId: params.organizationId,
      query: req.query,
      mode: req.mode,
      kind: params.kind ?? "search",
      providerUsed: null,
      status: extOutcome.providerStatus,
      resultCount: 0,
      latencyMs: Date.now() - started,
      filters: { dateRange: req.dateRange, allowedDomains: req.allowedDomains },
      errorMessage: extOutcome.warning,
    });
    throw new SearchEngineError(
      extOutcome.warning ?? "External search provider unavailable.",
      statusCode,
      extOutcome.providerStatus.toUpperCase(),
    );
  }

  // Combine & deduplicate across external + workspace
  const mergedRaw = [...(extOutcome?.results ?? []), ...workspaceItems];
  const deduped: NormalizedSearchResult[] = [];
  const seenCanonical = new Set<string>();
  let crossDups = extOutcome?.duplicatesRemoved ?? 0;

  for (const item of mergedRaw) {
    if (seenCanonical.has(item.canonicalUrl)) {
      crossDups++;
      continue;
    }
    seenCanonical.add(item.canonicalUrl);
    deduped.push(item);
  }

  deduped.sort((a, b) => b.relevanceScore - a.relevanceScore);
  const top = deduped.slice(0, req.topK).map((item, idx) => ({
    ...item,
    citationIndex: idx + 1,
  }));

  const evidence = extractEvidenceClaims(req.query, top, 10);
  const latencyMs = Date.now() - started;
  const providerStatus = extOutcome ? extOutcome.providerStatus : "workspace_only";
  const providerUsed = extOutcome?.providerUsed ?? (workspaceItems.length > 0 ? "workspace" : null);

  await recordSearchUsage({
    userId: params.userId,
    organizationId: params.organizationId,
    query: req.query,
    mode: req.mode,
    kind: params.kind ?? "search",
    providerUsed,
    status: "ok",
    resultCount: top.length,
    latencyMs,
    filters: {
      dateRange: req.dateRange,
      allowedDomains: req.allowedDomains,
      blockedDomains: req.blockedDomains,
    },
  });

  return {
    query: req.query,
    mode: req.mode,
    providerUsed,
    providerStatus,
    attempts: extOutcome?.attempts ?? [],
    results: top,
    evidence,
    duplicatesRemoved: crossDups,
    invalidUrlsRejected: extOutcome?.invalidUrlsRejected ?? 0,
    latencyMs,
    ...(extOutcome?.warning ? { warning: extOutcome.warning } : {}),
  };
}

export async function synthesizeGroundedResearch(params: {
  input: Partial<SearchRequestInput> & { depth?: ResearchDepth };
  userId: string;
  organizationId: string;
}): Promise<ResearchReportResponse> {
  const started = Date.now();
  const depth: ResearchDepth =
    params.input.depth === "brief" || params.input.depth === "deep" ? params.input.depth : "standard";

  const searchRes = await executeUnifiedSearch({
    input: {
      ...params.input,
      topK: params.input.topK ?? (depth === "deep" ? 12 : depth === "brief" ? 5 : 8),
    },
    userId: params.userId,
    organizationId: params.organizationId,
    kind: "research",
  });

  const citations = searchRes.results;
  const evidence = searchRes.evidence;
  const citationByIdx = new Map<number, NormalizedSearchResult>(citations.map((c) => [c.citationIndex, c]));

  const defaultAssumptions: string[] = [];
  if (citations.length === 0) {
    defaultAssumptions.push("No external or workspace sources matched the query; retrievedFacts is empty.");
  }
  const missingDateIndices = citations.filter((c) => !c.publishedAt).map((c) => c.citationIndex);
  if (missingDateIndices.length > 0) {
    defaultAssumptions.push(
      `Upstream providers did not report a publication date for source(s): [${missingDateIndices.join(", ")}].`,
    );
  }
  if (searchRes.warning) {
    defaultAssumptions.push(searchRes.warning);
  }

  const defaultFacts: GroundedFact[] = evidence.slice(0, 6).map((ev) => {
    const src = citationByIdx.get(ev.citationIndex);
    return {
      statement: ev.quote,
      citationIndices: [ev.citationIndex],
      sources: src
        ? [
            {
              index: src.citationIndex,
              title: src.title,
              url: src.url,
              domain: src.domain,
              publishedAt: src.publishedAt,
            },
          ]
        : [],
    };
  });

  if (citations.length === 0) {
    return {
      topic: searchRes.query,
      depth,
      mode: searchRes.mode,
      summary: "No verifiable sources were retrieved for this research topic.",
      retrievedFacts: [],
      assumptions: defaultAssumptions,
      modelAnalysis: {
        synthesis: "Unable to synthesize a grounded research brief because zero verified sources were retrieved.",
        gaps: ["Configure an external web search provider or upload relevant workspace documents."],
        followUps: [],
        analysisMode: "extractive_fallback",
      },
      citations: [],
      evidence: [],
      providerStatus: searchRes.providerStatus,
      providerAttempts: searchRes.attempts,
      duplicatesRemoved: searchRes.duplicatesRemoved,
      invalidUrlsRejected: searchRes.invalidUrlsRejected,
      latencyMs: Date.now() - started,
    };
  }

  const sourceBlock = citations
    .map(
      (c) =>
        `[${c.citationIndex}] Title: ${c.title} | Domain: ${c.domain} | Published: ${c.publishedAt ?? "not reported"} | URL: ${c.url}\nEvidence: ${c.snippet}`,
    )
    .join("\n\n");

  try {
    const llmResp = await nexusComplete({
      taskType: "longcontext",
      jsonMode: true,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are the NEXUS AI Research Synthesizer. Use ONLY the provided numbered sources [1..N]. " +
            "Never invent URLs, publication dates, or citations. Return strict JSON: " +
            '{"summary":"markdown citing [1], [2]...","retrievedFacts":[{"statement":"factual claim","citations":[1]}],"assumptions":["gap or unverified condition"],"analysis":"analytical interpretation & trade-offs clearly framed as model synthesis","gaps":["missing evidence"],"followUps":["follow-up question"]}',
        },
        {
          role: "user",
          content: `Research Topic: ${searchRes.query}\nDepth: ${depth}\n\nVerified Sources:\n${sourceBlock}`,
        },
      ],
    });

    const cleanJson = llmResp.content.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
    const parsed = JSON.parse(cleanJson) as {
      summary?: string;
      retrievedFacts?: Array<{ statement?: string; citations?: number[] }>;
      assumptions?: string[];
      analysis?: string;
      gaps?: string[];
      followUps?: string[];
    };

    const tracedFacts: GroundedFact[] = [];
    for (const f of parsed.retrievedFacts ?? []) {
      const statement = cleanText(f.statement, 500);
      if (!statement) continue;
      const validIds = Array.from(
        new Set(
          (f.citations ?? [])
            .map((n) => Number(n))
            .filter((n) => Number.isInteger(n) && citationByIdx.has(n)),
        ),
      );
      if (validIds.length === 0) continue; // Strict traceability: drop ungrounded facts
      tracedFacts.push({
        statement,
        citationIndices: validIds,
        sources: validIds.map((idx) => {
          const s = citationByIdx.get(idx)!;
          return {
            index: s.citationIndex,
            title: s.title,
            url: s.url,
            domain: s.domain,
            publishedAt: s.publishedAt,
          };
        }),
      });
    }

    return {
      topic: searchRes.query,
      depth,
      mode: searchRes.mode,
      summary: cleanText(parsed.summary, 4000) || defaultFacts.map((f, i) => `- ${f.statement} [${i + 1}]`).join("\n"),
      retrievedFacts: tracedFacts.length > 0 ? tracedFacts : defaultFacts,
      assumptions: Array.from(
        new Set([...(parsed.assumptions ?? []).map((a) => cleanText(a, 300)).filter(Boolean), ...defaultAssumptions]),
      ),
      modelAnalysis: {
        synthesis: cleanText(parsed.analysis, 2500) || "Model synthesis derived from retrieved evidence.",
        gaps: (parsed.gaps ?? []).map((g) => cleanText(g, 240)).filter(Boolean),
        followUps: (parsed.followUps ?? []).map((q) => cleanText(q, 240)).filter(Boolean).slice(0, 5),
        analysisMode: "llm",
        modelUsed: llmResp.modelUsed,
        providerUsed: llmResp.providerUsed,
      },
      citations,
      evidence,
      providerStatus: searchRes.providerStatus,
      providerAttempts: searchRes.attempts,
      duplicatesRemoved: searchRes.duplicatesRemoved,
      invalidUrlsRejected: searchRes.invalidUrlsRejected,
      latencyMs: Date.now() - started,
    };
  } catch {
    // Graceful non-fabricated fallback using real extracted evidence
    const bullets = defaultFacts
      .map((f) => `- ${f.statement} [${f.citationIndices.join(", ")}]`)
      .join("\n");
    return {
      topic: searchRes.query,
      depth,
      mode: searchRes.mode,
      summary: bullets,
      retrievedFacts: defaultFacts,
      assumptions: [
        ...defaultAssumptions,
        "AI synthesis model was unavailable; presenting verbatim extracted evidence claims.",
      ],
      modelAnalysis: {
        synthesis:
          "Extractive summary generated directly from top-ranked retrieved passages without additional LLM interpretation.",
        gaps: ["Configure GOOGLE_AI_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY for deeper comparative synthesis."],
        followUps: [],
        analysisMode: "extractive_fallback",
      },
      citations,
      evidence,
      providerStatus: searchRes.providerStatus,
      providerAttempts: searchRes.attempts,
      duplicatesRemoved: searchRes.duplicatesRemoved,
      invalidUrlsRejected: searchRes.invalidUrlsRejected,
      latencyMs: Date.now() - started,
    };
  }
}

export async function recordSearchUsage(params: {
  userId: string;
  organizationId: string;
  query: string;
  mode: string;
  kind: "search" | "research";
  providerUsed: string | null;
  status: string;
  resultCount: number;
  latencyMs: number;
  filters?: Record<string, unknown>;
  errorMessage?: string;
}): Promise<void> {
  try {
    await prisma.searchLog.create({
      data: {
        userId: params.userId,
        organizationId: params.organizationId,
        query: params.query,
        mode: params.mode,
        kind: params.kind,
        providerUsed: params.providerUsed,
        status: params.status,
        resultCount: params.resultCount,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        filters: (params.filters as object | undefined) ?? undefined,
        errorMessage: params.errorMessage ?? null,
      },
    });
    await logSecurityEvent({
      userId: params.userId,
      organizationId: params.organizationId,
      event: params.kind === "research" ? "research.synthesize" : "search.query",
      metadata: {
        mode: params.mode,
        providerUsed: params.providerUsed,
        status: params.status,
        resultCount: params.resultCount,
        latencyMs: params.latencyMs,
      },
    });
  } catch (err) {
    console.warn("[search-engine] Failed to record search usage:", err);
  }
}
