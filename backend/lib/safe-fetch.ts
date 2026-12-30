import net from "node:net";

function isPrivateV4(ip: string): boolean {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = p;
  return a === 127 || a === 10 || a === 0 ||
    (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 169 && b === 254);
}
function extractEmbeddedV4(h: string): string | null {
  const dotted = h.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted) return dotted[1];
  const hex = h.match(/^::(?:ffff:)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) {
    const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}
function isPrivateV6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  const v4 = extractEmbeddedV4(h);
  return v4 !== null && isPrivateV4(v4);
}

export function assertSafeFeedUrl(url: string): void {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error("Feed URL is not a valid URL"); }
  if (u.protocol !== "https:") throw new Error("Feed URL must use https");
  if (u.username || u.password) throw new Error("Feed URL must not contain credentials");
  const host = u.hostname.toLowerCase().replace(/\.+$/, "");
  if (host === "localhost" || host.endsWith(".local")) throw new Error("Feed URL host is not allowed");
  const v = net.isIP(host.replace(/^\[|\]$/g, ""));
  if (v === 4 && isPrivateV4(host)) throw new Error("Feed URL host is a private address");
  if (v === 6 && isPrivateV6(host)) throw new Error("Feed URL host is a private address");
}

export interface FeedAuth { username: string; password: string }

const MAX_REDIRECTS = 3;

/**
 * Fetch a dealer feed, optionally with HTTP Basic credentials.
 *
 * Redirects are followed manually rather than by the runtime. Credentials must never leave
 * the host the dealer entered them for: a feed that 302s to another origin would otherwise
 * hand that origin the dealer's password. Each hop is re-validated against the same SSRF
 * rules as the original URL, so a redirect cannot walk us onto an internal address either.
 */
export async function safeFetch(url: string, fetchImpl: typeof fetch = fetch, auth?: FeedAuth): Promise<string> {
  assertSafeFeedUrl(url);
  const origin = new URL(url).origin;
  const header = auth?.username
    ? `Basic ${Buffer.from(`${auth.username}:${auth.password ?? ""}`).toString("base64")}`
    : undefined;

  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const sameOrigin = new URL(current).origin === origin;
    const res = await fetchImpl(current, {
      redirect: "manual",
      headers: header && sameOrigin ? { Authorization: header } : undefined,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) throw new Error(`Feed fetch failed: ${res.status}`);
      current = new URL(location, current).toString();
      assertSafeFeedUrl(current);
      continue;
    }
    if (!res.ok) throw new Error(`Feed fetch failed: ${res.status}`);
    return res.text();
  }
  throw new Error("Feed fetch failed: too many redirects");
}
