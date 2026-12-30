import crypto from "node:crypto";

export interface SignedReq { method: string; uri: string; rawBody: string; signature: string; timestamp: string; }

const DECODE: Array<[RegExp, string]> = [
  [/%3A/gi, ":"], [/%2F/gi, "/"], [/%3F/gi, "?"], [/%40/gi, "@"], [/%21/gi, "!"],
  [/%24/gi, "$"], [/%27/gi, "'"], [/%28/gi, "("], [/%29/gi, ")"], [/%2A/gi, "*"],
  [/%2C/gi, ","], [/%3B/gi, ";"],
];

// HubSpot signs the URL-decoded request URI — the WHOLE URI, query string included.
// Proven against a real signed request: HubSpot appends userEmail as a query param and
// signs it decoded (`user@example.com`) while it arrives on the wire encoded
// (`user%40example.com`). Decoding only the path made every request 401.
// The set below is deliberately narrow. No output char is '%' or a hex digit, so a pass
// can never synthesise a new decodable triplet — one pass is already the fixed point, and
// double-encoding (%2540) simply fails to match, i.e. fails closed. Excluding %26/%3D
// keeps the '&'/'=' sequence identical between the wire URI and the hashed string, so the
// parsed portalId always matches the signed one (no cross-tenant access via re-encoding).
function decodeUri(uri: string): string {
  let decoded = uri;
  for (const [re, ch] of DECODE) decoded = decoded.replace(re, ch);
  return decoded;
}

export function verifyHubSpotSignature(clientSecret: string, req: SignedReq, nowMs = Date.now()): boolean {
  if (!clientSecret) return false;
  const ts = Number(req.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > 300_000) return false;
  const raw = `${req.method}${decodeUri(req.uri)}${req.rawBody}${req.timestamp}`;
  const expected = crypto.createHmac("sha256", clientSecret).update(raw).digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(req.signature ?? "");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
