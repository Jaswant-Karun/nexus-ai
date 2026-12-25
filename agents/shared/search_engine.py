"""NEXUS AI — Configurable External Search Provider Adapter, Normalization, Ranking & Evidence Extraction."""

from __future__ import annotations

import ipaddress
import os
import re
import time
from typing import Any, Callable, Literal
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import httpx
from pydantic import BaseModel, Field

SearchProviderName = Literal["tavily", "serper", "brave", "searxng", "custom"]
_TRACKING_PARAMS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid", "ref"}
_VALID_DATE_RANGES = {"all", "24h", "7d", "30d", "1y"}


class SearchValidationError(ValueError):
    """Raised when a search or research request fails validation."""


class ExternalSearchRequest(BaseModel):
    query: str = Field(min_length=2, max_length=500)
    top_k: int = Field(default=6, ge=1, le=25)
    provider: str = "auto"
    date_range: Literal["all", "24h", "7d", "30d", "1y"] = "all"
    allowed_domains: list[str] = Field(default_factory=list, max_length=20)
    blocked_domains: list[str] = Field(default_factory=list, max_length=20)
    timeout_seconds: float | None = Field(default=None, ge=1.0, le=60.0)


class NormalizedSearchResult(BaseModel):
    id: str
    citation_index: int = 0
    source_type: Literal["external", "document", "memory", "knowledge_graph"] = "external"
    title: str
    url: str
    canonical_url: str
    domain: str
    snippet: str
    published_at: str | None = None
    author: str | None = None
    provider: str
    raw_score: float = 0.0
    relevance_score: float = 0.0
    metadata_status: Literal["complete", "partial"] = "partial"
    metadata_missing: list[str] = Field(default_factory=list)


class EvidenceClaim(BaseModel):
    claim_id: str
    citation_index: int
    source_id: str
    source_title: str
    source_url: str
    domain: str
    published_at: str | None = None
    quote: str
    relevance_score: float
    matched_terms: list[str] = Field(default_factory=list)


class ProviderAttemptStatus(BaseModel):
    provider: str
    status: Literal["ok", "timeout", "unavailable", "unconfigured", "error"]
    latency_ms: float = 0.0
    result_count: int = 0
    error: str | None = None


class ExternalSearchResponse(BaseModel):
    query: str
    provider_used: str | None = None
    provider_status: Literal["ok", "unconfigured", "unavailable", "timeout"]
    attempts: list[ProviderAttemptStatus] = Field(default_factory=list)
    results: list[NormalizedSearchResult] = Field(default_factory=list)
    evidence: list[EvidenceClaim] = Field(default_factory=list)
    duplicates_removed: int = 0
    invalid_urls_rejected: int = 0
    latency_ms: float = 0.0
    error: str | None = None


def normalize_domain(domain: str) -> str:
    cleaned = domain.strip().lower().lstrip(".")
    if cleaned.startswith("www."):
        cleaned = cleaned[4:]
    return cleaned


def _is_unsafe_host(host: str) -> bool:
    clean = host.strip().lower().strip("[]")
    if not clean or clean in {"localhost", "localhost.localdomain", "metadata.google.internal"}:
        return True
    if clean.endswith((".localhost", ".local", ".internal", ".arpa")):
        return True
    if clean.isdigit() or clean.startswith("0x"):
        return True
    try:
        ip_obj = ipaddress.ip_address(clean)
        return (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        )
    except ValueError:
        return False


def validate_and_canonicalize_url(raw_url: Any) -> tuple[str, str, str] | None:
    """Validate strict public http/https URL (blocking SSRF hosts/IPs) and return (url, canonical_url, domain) or None."""
    if not isinstance(raw_url, str):
        return None
    candidate = raw_url.strip()
    if not candidate or len(candidate) > 2048 or candidate.startswith(("#", "javascript:", "data:", "vbscript:", "mailto:")):
        return None

    try:
        parsed = urlparse(candidate)
    except Exception:
        return None

    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password:
        return None

    host = (parsed.hostname or "").lower()
    if not host or "." not in host or _is_unsafe_host(host):
        return None

    domain = host[4:] if host.startswith("www.") else host
    filtered_q = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k.lower() not in _TRACKING_PARAMS]
    norm_path = parsed.path.rstrip("/") or "/"
    canonical = urlunparse((scheme, domain, norm_path, "", urlencode(filtered_q), ""))
    return candidate, canonical, domain


def _clean_text(val: Any, max_len: int = 1200) -> str:
    if not isinstance(val, str):
        return ""
    return re.sub(r"\s+", " ", val).strip()[:max_len]


def _extract_published_at(raw: dict[str, Any]) -> str | None:
    for key in ("published_at", "publishedDate", "published_date", "date", "age", "page_age"):
        val = raw.get(key)
        if isinstance(val, str) and val.strip():
            text = val.strip()
            # Reject obvious non-dates
            if text.lower() in {"unknown", "n/a", "none", "null", "today"}:
                continue
            return text[:64]
    return None


def _relevance_score(query: str, title: str, snippet: str, raw_score: float | None, has_pub_date: bool) -> float:
    terms = [t for t in re.findall(r"[a-z0-9]{2,}", query.lower())]
    if not terms:
        base = min(max(float(raw_score or 0.5), 0.0), 1.0)
        return round(base, 4)

    title_lower = title.lower()
    snip_lower = snippet.lower()
    title_hits = sum(1 for t in set(terms) if t in title_lower)
    snip_hits = sum(1 for t in set(terms) if t in snip_lower)
    unique_count = max(len(set(terms)), 1)

    term_score = (title_hits / unique_count) * 0.45 + (snip_hits / unique_count) * 0.35
    upstream = min(max(float(raw_score or 0.5), 0.0), 1.0) * 0.17
    meta_bonus = 0.03 if has_pub_date else 0.0
    return round(min(1.0, term_score + upstream + meta_bonus), 4)


def extract_evidence_claims(query: str, results: list[NormalizedSearchResult], max_claims: int = 8) -> list[EvidenceClaim]:
    terms = [t for t in re.findall(r"[a-z0-9]{2,}", query.lower())]
    claims: list[EvidenceClaim] = []
    for idx, res in enumerate(results, start=1):
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", res.snippet) if len(s.strip()) >= 20]
        if not sentences:
            sentences = [res.snippet] if len(res.snippet.strip()) >= 12 else []
        if not sentences:
            continue

        best_sentence = max(
            sentences,
            key=lambda s: sum(1 for t in terms if t in s.lower()),
        )
        matched = [t for t in dict.fromkeys(terms) if t in best_sentence.lower()][:8]
        claims.append(
            EvidenceClaim(
                claim_id=f"ev_{idx}",
                citation_index=res.citation_index or idx,
                source_id=res.id,
                source_title=res.title,
                source_url=res.url,
                domain=res.domain,
                published_at=res.published_at,
                quote=best_sentence[:360],
                relevance_score=res.relevance_score,
                matched_terms=matched,
            )
        )
        if len(claims) >= max_claims:
            break
    return claims


# ── Pluggable Provider Adapter Registry ───────────────────────────────────────

RawProviderFn = Callable[[ExternalSearchRequest, float], list[dict[str, Any]]]
_CUSTOM_PROVIDERS: dict[str, RawProviderFn] = {}


def register_search_provider(name: str, handler: RawProviderFn) -> None:
    _CUSTOM_PROVIDERS[name.strip().lower()] = handler


def unregister_search_provider(name: str) -> None:
    _CUSTOM_PROVIDERS.pop(name.strip().lower(), None)


def _search_tavily(req: ExternalSearchRequest, timeout_s: float) -> list[dict[str, Any]]:
    api_key = os.getenv("TAVILY_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("UNCONFIGURED:TAVILY_API_KEY missing")

    payload: dict[str, Any] = {
        "api_key": api_key,
        "query": req.query,
        "max_results": req.top_k,
        "search_depth": "advanced" if req.top_k > 6 else "basic",
        "include_answer": False,
    }
    if req.allowed_domains:
        payload["include_domains"] = req.allowed_domains
    if req.blocked_domains:
        payload["exclude_domains"] = req.blocked_domains

    days_map = {"24h": 1, "7d": 7, "30d": 30, "1y": 365}
    if req.date_range in days_map:
        payload["days"] = days_map[req.date_range]

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post("https://api.tavily.com/search", json=payload)
        resp.raise_for_status()
        data = resp.json()

    items = data.get("results") if isinstance(data, dict) else []
    out: list[dict[str, Any]] = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        out.append(
            {
                "title": item.get("title"),
                "url": item.get("url"),
                "snippet": item.get("content") or item.get("snippet"),
                "published_at": item.get("published_date") or item.get("published_at"),
                "score": item.get("score"),
            }
        )
    return out


def _search_serper(req: ExternalSearchRequest, timeout_s: float) -> list[dict[str, Any]]:
    api_key = os.getenv("SERPER_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("UNCONFIGURED:SERPER_API_KEY missing")

    q = req.query
    if req.allowed_domains:
        q = f"{q} ({' OR '.join(f'site:{d}' for d in req.allowed_domains[:4])})"

    tbs_map = {"24h": "qdr:d", "7d": "qdr:w", "30d": "qdr:m", "1y": "qdr:y"}
    body: dict[str, Any] = {"q": q, "num": req.top_k}
    if req.date_range in tbs_map:
        body["tbs"] = tbs_map[req.date_range]

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.post(
            "https://google.serper.dev/search",
            headers={"X-API-KEY": api_key, "Content-Type": "application/json"},
            json=body,
        )
        resp.raise_for_status()
        data = resp.json()

    items = data.get("organic") if isinstance(data, dict) else []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(items or []):
        if not isinstance(item, dict):
            continue
        out.append(
            {
                "title": item.get("title"),
                "url": item.get("link") or item.get("url"),
                "snippet": item.get("snippet"),
                "published_at": item.get("date"),
                "score": max(0.3, 1.0 - idx * 0.06),
            }
        )
    return out


def _search_brave(req: ExternalSearchRequest, timeout_s: float) -> list[dict[str, Any]]:
    api_key = os.getenv("BRAVE_SEARCH_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("UNCONFIGURED:BRAVE_SEARCH_API_KEY missing")

    params: dict[str, Any] = {"q": req.query, "count": req.top_k}
    freshness = {"24h": "pd", "7d": "pw", "30d": "pm", "1y": "py"}
    if req.date_range in freshness:
        params["freshness"] = freshness[req.date_range]

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.get(
            "https://api.search.brave.com/res/v1/web/search",
            headers={"Accept": "application/json", "X-Subscription-Token": api_key},
            params=params,
        )
        resp.raise_for_status()
        data = resp.json()

    web_obj = data.get("web") if isinstance(data, dict) else {}
    items = web_obj.get("results") if isinstance(web_obj, dict) else []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(items or []):
        if not isinstance(item, dict):
            continue
        out.append(
            {
                "title": item.get("title"),
                "url": item.get("url"),
                "snippet": item.get("description") or item.get("snippet"),
                "published_at": item.get("page_age") or item.get("age"),
                "score": max(0.3, 1.0 - idx * 0.06),
            }
        )
    return out


def _search_searxng(req: ExternalSearchRequest, timeout_s: float) -> list[dict[str, Any]]:
    base_url = os.getenv("SEARXNG_URL", "").strip().rstrip("/")
    if not base_url:
        raise RuntimeError("UNCONFIGURED:SEARXNG_URL missing")

    params: dict[str, Any] = {"q": req.query, "format": "json"}
    time_map = {"24h": "day", "7d": "week", "30d": "month", "1y": "year"}
    if req.date_range in time_map:
        params["time_range"] = time_map[req.date_range]

    with httpx.Client(timeout=timeout_s) as client:
        resp = client.get(f"{base_url}/search", params=params)
        resp.raise_for_status()
        data = resp.json()

    items = data.get("results") if isinstance(data, dict) else []
    out: list[dict[str, Any]] = []
    for item in (items or [])[: req.top_k]:
        if not isinstance(item, dict):
            continue
        out.append(
            {
                "title": item.get("title"),
                "url": item.get("url"),
                "snippet": item.get("content") or item.get("snippet"),
                "published_at": item.get("publishedDate") or item.get("published_at"),
                "author": item.get("author"),
                "score": item.get("score"),
            }
        )
    return out


_BUILTIN_PROVIDERS: dict[str, RawProviderFn] = {
    "tavily": _search_tavily,
    "serper": _search_serper,
    "brave": _search_brave,
    "searxng": _search_searxng,
}


def configured_provider_order(requested_provider: str = "auto") -> list[str]:
    req_norm = (requested_provider or "auto").strip().lower()
    if req_norm != "auto":
        return [req_norm]

    env_primary = os.getenv("SEARCH_PROVIDER", "auto").strip().lower()
    env_fallbacks = [
        p.strip().lower()
        for p in os.getenv("SEARCH_FALLBACK_PROVIDERS", "tavily,serper,brave,searxng").split(",")
        if p.strip()
    ]
    order: list[str] = []
    if env_primary and env_primary != "auto":
        order.append(env_primary)
    for p in list(_CUSTOM_PROVIDERS.keys()) + env_fallbacks:
        if p not in order:
            order.append(p)
    return order


def normalize_and_rank_results(
    query: str,
    raw_items: list[dict[str, Any]],
    *,
    provider: str,
    top_k: int,
    allowed_domains: list[str] | None = None,
    blocked_domains: list[str] | None = None,
) -> tuple[list[NormalizedSearchResult], int, int]:
    allowed = {normalize_domain(d) for d in (allowed_domains or []) if d.strip()}
    blocked = {normalize_domain(d) for d in (blocked_domains or []) if d.strip()}

    seen_urls: set[str] = set()
    seen_fingerprints: set[tuple[str, str]] = set()
    invalid_urls = 0
    duplicates = 0
    accepted: list[NormalizedSearchResult] = []

    for idx, raw in enumerate(raw_items):
        if not isinstance(raw, dict):
            continue
        url_parts = validate_and_canonicalize_url(raw.get("url"))
        if not url_parts:
            invalid_urls += 1
            continue
        raw_url, canonical_url, domain = url_parts

        if allowed and not any(domain == d or domain.endswith(f".{d}") for d in allowed):
            continue
        if blocked and any(domain == d or domain.endswith(f".{d}") for d in blocked):
            continue

        title = _clean_text(raw.get("title"), 240) or domain
        snippet = _clean_text(raw.get("snippet") or raw.get("content") or "", 1000)
        if not snippet:
            snippet = title

        fp = (domain, re.sub(r"\W+", "", title.lower())[:64])
        if canonical_url in seen_urls or fp in seen_fingerprints:
            duplicates += 1
            continue
        seen_urls.add(canonical_url)
        seen_fingerprints.add(fp)

        published_at = _extract_published_at(raw)
        author = _clean_text(raw.get("author"), 120) or None
        raw_score = float(raw.get("score") or 0.5) if raw.get("score") is not None else 0.5
        missing: list[str] = []
        if not published_at:
            missing.append("published_at")
        if not author:
            missing.append("author")

        score = _relevance_score(query, title, snippet, raw_score, bool(published_at))
        accepted.append(
            NormalizedSearchResult(
                id=f"src_{idx + 1}",
                source_type="external",
                title=title,
                url=raw_url,
                canonical_url=canonical_url,
                domain=domain,
                snippet=snippet,
                published_at=published_at,
                author=author,
                provider=provider,
                raw_score=round(min(max(raw_score, 0.0), 1.0), 4),
                relevance_score=score,
                metadata_status="complete" if not missing else "partial",
                metadata_missing=missing,
            )
        )

    accepted.sort(key=lambda r: r.relevance_score, reverse=True)
    top_results = accepted[:top_k]
    for i, r in enumerate(top_results, start=1):
        r.citation_index = i
    return top_results, duplicates, invalid_urls


def execute_external_search(request: ExternalSearchRequest | dict[str, Any]) -> ExternalSearchResponse:
    started = time.perf_counter()
    if isinstance(request, dict):
        query_raw = str(request.get("query") or "")
        if len(query_raw.strip()) < 2:
            raise SearchValidationError("Search query must be at least 2 characters.")
        req = ExternalSearchRequest(**{**request, "query": query_raw.strip()})
    else:
        clean_q = request.query.strip()
        if len(clean_q) < 2:
            raise SearchValidationError("Search query must be at least 2 characters.")
        req = request.model_copy(update={"query": clean_q})

    timeout_s = req.timeout_seconds or float(os.getenv("SEARCH_TIMEOUT_S", "10"))
    providers = configured_provider_order(req.provider)
    attempts: list[ProviderAttemptStatus] = []

    had_timeout = False
    had_unavailable = False

    for provider_name in providers:
        fn = _CUSTOM_PROVIDERS.get(provider_name) or _BUILTIN_PROVIDERS.get(provider_name)
        if not fn:
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="error",
                    error=f"Unknown search provider '{provider_name}'",
                )
            )
            continue

        p_start = time.perf_counter()
        try:
            raw_items = fn(req, timeout_s)
            norm_results, dups, invalid_urls = normalize_and_rank_results(
                req.query,
                raw_items,
                provider=provider_name,
                top_k=req.top_k,
                allowed_domains=req.allowed_domains,
                blocked_domains=req.blocked_domains,
            )
            p_ms = round((time.perf_counter() - p_start) * 1000, 2)
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="ok",
                    latency_ms=p_ms,
                    result_count=len(norm_results),
                )
            )
            evidence = extract_evidence_claims(req.query, norm_results)
            return ExternalSearchResponse(
                query=req.query,
                provider_used=provider_name,
                provider_status="ok",
                attempts=attempts,
                results=norm_results,
                evidence=evidence,
                duplicates_removed=dups,
                invalid_urls_rejected=invalid_urls,
                latency_ms=round((time.perf_counter() - started) * 1000, 2),
            )
        except httpx.TimeoutException as exc:
            had_timeout = True
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="timeout",
                    latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                    error=f"Timed out after {timeout_s}s: {exc}",
                )
            )
        except TimeoutError as exc:
            had_timeout = True
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="timeout",
                    latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                    error=f"Timed out after {timeout_s}s: {exc}",
                )
            )
        except RuntimeError as exc:
            msg = str(exc)
            if msg.startswith("UNCONFIGURED:"):
                attempts.append(
                    ProviderAttemptStatus(
                        provider=provider_name,
                        status="unconfigured",
                        latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                        error=msg.removeprefix("UNCONFIGURED:"),
                    )
                )
            else:
                had_unavailable = True
                attempts.append(
                    ProviderAttemptStatus(
                        provider=provider_name,
                        status="unavailable",
                        latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                        error=msg,
                    )
                )
        except httpx.HTTPError as exc:
            had_unavailable = True
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="unavailable",
                    latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                    error=str(exc),
                )
            )
        except Exception as exc:
            had_unavailable = True
            attempts.append(
                ProviderAttemptStatus(
                    provider=provider_name,
                    status="error",
                    latency_ms=round((time.perf_counter() - p_start) * 1000, 2),
                    error=str(exc),
                )
            )

    overall_status: Literal["unconfigured", "unavailable", "timeout"] = (
        "timeout" if had_timeout and not had_unavailable else "unavailable" if had_unavailable or had_timeout else "unconfigured"
    )
    summary_err = (
        "No external search provider API key or URL configured (set TAVILY_API_KEY, SERPER_API_KEY, BRAVE_SEARCH_API_KEY, or SEARXNG_URL)."
        if overall_status == "unconfigured"
        else "Configured external search provider(s) timed out or failed."
    )
    return ExternalSearchResponse(
        query=req.query,
        provider_used=None,
        provider_status=overall_status,
        attempts=attempts,
        results=[],
        evidence=[],
        latency_ms=round((time.perf_counter() - started) * 1000, 2),
        error=summary_err,
    )
