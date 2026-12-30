import type { Vehicle } from "../vehicle.js";
import { detectMapping, mapRow, type Mapping } from "./field-map.js";

/** Parse a feed and report which canonical fields its keys resolved to. */
export function parseJsonFeed(raw: string): { vehicles: Vehicle[]; mapping: Mapping } {
  const data = JSON.parse(raw);
  const rows: any[] = Array.isArray(data) ? data : Array.isArray(data?.vehicles) ? data.vehicles : (null as any);
  if (!Array.isArray(rows)) throw new Error("JSON feed must be an array or { vehicles: [...] }");

  // Flatten to string cells so JSON and CSV feeds share one alias detection path — a DMS
  // that exports JSON names its keys just as inconsistently as one exporting CSV.
  const flat = rows.map(flatten);
  const headers = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  const mapping = detectMapping(headers, flat.slice(0, 20));
  return { vehicles: flat.map((r) => mapRow(r, mapping)), mapping };
}

function flatten(r: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(r ?? {})) {
    if (v === null || v === undefined || v === "") continue;
    // Arrays (typically photos) become delimited strings; mapRow splits them back out.
    out[k] = Array.isArray(v) ? v.filter((x) => x != null).map(String).join("|") : String(v);
  }
  return out;
}

export function jsonAdapter(raw: string): Vehicle[] {
  return parseJsonFeed(raw).vehicles;
}
