import { isProtectedRoutePath } from "@/lib/protected-routes";

type FetchFn = typeof fetch;

let _rawFetch: FetchFn | null = null;
let _refreshInFlight: Promise<boolean> | null = null;
let _redirectingToLogin = false;

function getRawFetch(): FetchFn {
  if (_rawFetch) return _rawFetch;
  return globalThis.fetch.bind(globalThis);
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function isSameOriginApiPath(url: string): string | null {
  if (url.startsWith("/api/")) return url;
  if (typeof window === "undefined") return null;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/")) {
      return `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    return null;
  }
  return null;
}

function hasExplicitAuthHeader(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  return headers.has("authorization") || headers.has("x-api-key");
}

function isAuthLifecyclePath(apiPath: string): boolean {
  return (
    apiPath.startsWith("/api/auth/login") ||
    apiPath.startsWith("/api/auth/register") ||
    apiPath.startsWith("/api/auth/refresh") ||
    apiPath.startsWith("/api/auth/logout") ||
    apiPath.startsWith("/api/auth/clear") ||
    apiPath.startsWith("/api/auth/otp") ||
    apiPath.startsWith("/api/auth/forgot-password") ||
    apiPath.startsWith("/api/auth/reset-password") ||
    apiPath.startsWith("/api/auth/verify-email")
  );
}

export async function refreshBrowserSession(baseFetch?: FetchFn): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (_refreshInFlight) return _refreshInFlight;

  const fetchImpl = baseFetch ?? getRawFetch();
  _refreshInFlight = (async () => {
    try {
      const res = await fetchImpl("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      _refreshInFlight = null;
    }
  })();

  return _refreshInFlight;
}

function redirectToLoginIfProtected(): void {
  if (typeof window === "undefined" || _redirectingToLogin) return;
  const { pathname, search } = window.location;
  if (!isProtectedRoutePath(pathname)) return;
  _redirectingToLogin = true;
  const from = `${pathname}${search}`;
  window.location.replace(`/login?from=${encodeURIComponent(from)}`);
}

export async function authFetchWithBase(
  baseFetch: FetchFn,
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const apiPath = isSameOriginApiPath(getRequestUrl(input));
  const nextInit: RequestInit =
    apiPath && !init?.credentials
      ? { ...init, credentials: "include" }
      : (init ?? {});

  const retryInput =
    typeof window !== "undefined" && input instanceof Request ? input.clone() : input;

  const response = await baseFetch(input, nextInit);

  if (
    response.status !== 401 ||
    typeof window === "undefined" ||
    !apiPath ||
    isAuthLifecyclePath(apiPath) ||
    hasExplicitAuthHeader(input, init) ||
    nextInit.body instanceof ReadableStream
  ) {
    return response;
  }

  const refreshed = await refreshBrowserSession(baseFetch);
  if (refreshed) {
    return baseFetch(retryInput, nextInit);
  }

  redirectToLoginIfProtected();
  return response;
}

export async function authFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return authFetchWithBase(getRawFetch(), input, init);
}

export function installGlobalAuthFetch(): () => void {
  if (typeof window === "undefined") return () => {};
  if (_rawFetch) return () => {};

  const originalFetch = window.fetch.bind(window);
  _rawFetch = originalFetch;

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    authFetchWithBase(originalFetch, input, init)) as typeof fetch;

  return () => {
    if (_rawFetch === originalFetch) {
      window.fetch = originalFetch;
      _rawFetch = null;
    }
  };
}
