import { safeFetch, type FeedAuth } from "./safe-fetch.js";
import { parseCsvFeed } from "../../sync/src/adapters/csv.js";
import { parseJsonFeed } from "../../sync/src/adapters/json.js";
import { parseXmlFeed } from "./xml-feed.js";
import type { Vehicle } from "../../sync/src/vehicle.js";
import type { Mapping } from "../../sync/src/adapters/field-map.js";

const ADAPTERS: Record<string, (raw: string) => { vehicles: Vehicle[]; mapping: Mapping }> =
  { csv: parseCsvFeed, json: parseJsonFeed, xml: parseXmlFeed };

/** Dealer-facing labels for the canonical fields; used in the coverage report. */
const LABELS: Record<string, string> = {
  vin: "VIN", stockNumber: "stock number", year: "year", make: "make", model: "model",
  condition: "new/used", bodyType: "body type", price: "price", miles: "mileage",
  fuelType: "fuel type", extColor: "exterior color", locationId: "location",
  category: "category", description: "description", photos: "photos",
};

export interface ValidateDeps { fetchText?: (u: string) => Promise<string>; auth?: FeedAuth; }

/**
 * Turn a transport failure into something a dealer can act on. Node's fetch reports
 * every network problem as the bare string "fetch failed" and hides the real reason in
 * `cause.code`, so the unwrapped message tells the person nothing about what to fix.
 */
export function explainFetchFailure(url: string, e: any): string {
  let host = url;
  try { host = new URL(url).hostname; } catch { /* keep the raw string if it won't parse */ }
  const code = e?.cause?.code ?? e?.code;

  switch (code) {
    case "ENOTFOUND":
      return `We couldn't find "${host}". That address doesn't exist — check it for a typo, or ask your feed provider to confirm the hostname.`;
    case "EAI_AGAIN":
      return `We couldn't look up "${host}" right now. This is usually temporary — try again in a minute.`;
    case "ECONNREFUSED":
      return `"${host}" refused the connection. The address exists but nothing is serving the feed there.`;
    case "ECONNRESET":
      return `"${host}" closed the connection before sending the feed. Try again; if it repeats, your feed provider will need to look at it.`;
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
    case "UND_ERR_HEADERS_TIMEOUT":
      return `"${host}" took too long to respond. Check the feed loads in a browser.`;
    case "CERT_HAS_EXPIRED":
      return `The security certificate for "${host}" has expired, so we won't download from it.`;
    case "ERR_TLS_CERT_ALTNAME_INVALID":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
      return `We couldn't verify the security certificate for "${host}", so we won't download from it.`;
  }

  // safeFetch rejects non-2xx itself; translate the status rather than echoing a number.
  const status = /Feed fetch failed: (\d{3})/.exec(String(e?.message ?? ""))?.[1];
  if (status === "404") return `There's no file at that address (404). The site is reachable, so it's the path that's wrong.`;
  if (status === "401" || status === "403") return `"${host}" refused us access (${status}). If this feed needs a username and password, enter them below and save again.`;
  if (status && status.startsWith("5")) return `"${host}" returned a server error (${status}). That's a problem on their end; try again later.`;

  // Anything already written for a human (the safeFetch URL guards) passes through intact.
  const msg = String(e?.message ?? e);
  return /^Feed URL /.test(msg) ? msg : `Couldn't read that feed: ${msg}${code ? ` (${code})` : ""}`;
}

export interface FeedCoverage {
  matched: string[];
  unmatched: string[];
  guessed: string[];
  withPrice: number;
  withPhotos: number;
}

export async function validateFeed(url: string, format: string, deps: ValidateDeps = {}): Promise<{ ok: boolean; vehicleCount: number; error?: string; coverage?: FeedCoverage }> {
  const adapter = ADAPTERS[format];
  if (!adapter) return { ok: false, vehicleCount: 0, error: `Unsupported feed format: ${format}` };
  let raw: string;
  try {
    raw = deps.fetchText ? await deps.fetchText(url) : await safeFetch(url, fetch, deps.auth);
  } catch (e: any) {
    return { ok: false, vehicleCount: 0, error: explainFetchFailure(url, e) };
  }
  let vehicles: Vehicle[];
  let mapping: Mapping;
  try {
    const parsed = adapter(raw);
    mapping = parsed.mapping;
    vehicles = parsed.vehicles.filter((v) => Number.isFinite(v.year));
  } catch (e: any) {
    return { ok: false, vehicleCount: 0, error: `Couldn't parse that feed: ${e?.message ?? e}` };
  }
  if (vehicles.length === 0) {
    // Distinguish "we downloaded the wrong kind of file" from "right file, wrong columns" —
    // the fixes are completely different and the dealer can only act if we say which.
    const looksLikeHtml = format !== "xml" && /^\s*(<!doctype|<html)/i.test(raw);
    if (looksLikeHtml) {
      return { ok: false, vehicleCount: 0, error: `That address returned a web page, not a ${format.toUpperCase()} file. Use the direct export link your DMS or website provider gives you.` };
    }
    const header = raw.split(/\r?\n/)[0]?.slice(0, 200) ?? "";
    return {
      ok: false, vehicleCount: 0,
      error: `We read the file but found no usable vehicles — every row was missing a valid Year. Check the column names match your export.${header ? ` First line seen: "${header}"` : ""}`,
    };
  }
  // A feed can import cleanly and still produce listings with no price or photos, because
  // its headers simply did not match anything. Report that instead of a bare success count.
  return {
    ok: true,
    vehicleCount: vehicles.length,
    coverage: {
      matched: Object.keys(mapping.fields).map((f) => LABELS[f] ?? f).concat(mapping.photoColumns.length ? ["photos"] : []),
      unmatched: mapping.missing.map((f) => LABELS[f] ?? f),
      guessed: mapping.guessed,
      withPrice: vehicles.filter((v) => v.price != null).length,
      withPhotos: vehicles.filter((v) => v.photos.length > 0).length,
    },
  };
}
