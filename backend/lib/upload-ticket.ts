import crypto from "node:crypto";

/**
 * A ticket proves "this browser tab was opened by portal N's settings panel". The iframe is
 * a plain hosted page — HubSpot does not sign its requests — so it presents this instead.
 * Signed and short-lived: a leaked URL is useless within minutes and cannot name another portal.
 */
const TTL_MS = 15 * 60 * 1000;

function secret(): string {
  const s = process.env.HUBSPOT_CLIENT_SECRET;
  if (!s) throw new Error("HUBSPOT_CLIENT_SECRET is required to sign upload tickets");
  return s;
}

export function mintTicket(portalId: number, nowMs = Date.now(), rand = crypto.randomBytes(9).toString("base64url")): string {
  const payload = `${portalId}.${nowMs}.${rand}`;
  const sig = crypto.createHmac("sha256", secret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

/** Returns the portal the ticket was minted for, or null if it is forged, malformed or expired. */
export function verifyTicket(ticket: string, nowMs = Date.now()): number | null {
  const parts = String(ticket ?? "").split(".");
  if (parts.length !== 4) return null;
  const [portal, issued, rand, sig] = parts;
  const expected = crypto.createHmac("sha256", secret()).update(`${portal}.${issued}.${rand}`).digest("base64url");
  const a = Buffer.from(expected), b = Buffer.from(sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const issuedMs = Number(issued);
  const portalId = Number(portal);
  if (!Number.isFinite(issuedMs) || !Number.isFinite(portalId)) return null;
  // Reject future-dated tickets too: a clock-skewed or crafted timestamp would extend the window.
  if (nowMs < issuedMs - 60_000 || nowMs - issuedMs > TTL_MS) return null;
  return portalId;
}
