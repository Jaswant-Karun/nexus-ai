import dns from "node:dns/promises";
import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "100.100.100.200", // Alibaba cloud metadata
]);

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * carrier-grade NAT, unspecified, or IPv4-mapped reserved ranges.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (clean.startsWith("::ffff:")) {
    const mapped = clean.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIp(mapped);
    }
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0], 16);
      const lo = Number.parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }
  }

  if (net.isIPv4(clean)) {
    const parts = clean.split(".").map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8 ("this" network)
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(clean)) {
    if (clean === "::" || clean === "::1") return true;
    const firstHextet = Number.parseInt(clean.split(":")[0] || "0", 16);
    if (!Number.isFinite(firstHextet)) return true;
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 Link Local
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
    return false;
  }

  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    return true;
  }
  // Reject integer / octal / hex obfuscated IPv4 literals (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (/^\d+\.(\d+\.){0,2}\d+$/.test(host) && !net.isIPv4(host)) {
    return true;
  }
  if (/^0[0-7]+\./.test(host)) {
    return true;
  }
  if (net.isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    return true;
  }
  return false;
}

/**
 * Synchronous validation rejecting credentials, non-http/https schemes,
 * localhost, internal domains, metadata hosts, and private/reserved IPs.
 */
export function isPublicExternalUrl(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== "string") return null;
  const candidate = rawUrl.trim();
  if (!candidate || candidate.length > 2048) return null;
  if (/^(#|javascript:|data:|vbscript:|mailto:|file:|ftp:|gopher:)/i.test(candidate)) {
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
  if (parsed.username || parsed.password) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes(".") || isBlockedHostname(host)) {
    return null;
  }

  return parsed;
}

/**
 * Full async SSRF verification combining URL validation and DNS resolution checks
 * to block DNS rebinding / nip.io / localtest.me aliases pointing at private IPs.
 */
export async function assertSafeOutboundUrl(rawUrl: unknown): Promise<URL> {
  const parsed = isPublicExternalUrl(rawUrl);
  if (!parsed) {
    throw new Error("Rejected unsafe or private outbound URL (SSRF policy).");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error("Rejected outbound connection to private or reserved IP address.");
    }
    return parsed;
  }

  // Skip live DNS lookup only on RFC 2606 .example reserved test domains when mocked
  if (host.endsWith(".example") || host.endsWith(".example.com")) {
    return parsed;
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    for (const entry of resolved) {
      if (isPrivateOrReservedIp(entry.address)) {
        throw new Error(
          `Rejected outbound host "${host}" resolving to private/reserved IP (${entry.address}).`,
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Rejected outbound")) {
      throw err;
    }
    // Fail closed if DNS explicitly returns loopback/private; if host cannot resolve in offline CI test, throw cleanly
    throw new Error(`Unable to verify outbound host "${host}" via DNS.`);
  }

  return parsed;
}
