import { parseCsv } from "../csv.js";
import type { Vehicle } from "../vehicle.js";
import { detectMapping, mapRow, type Mapping } from "./field-map.js";

/** Parse a feed and report which canonical fields its headers resolved to. */
export function parseCsvFeed(text: string): { vehicles: Vehicle[]; mapping: Mapping } {
  const rows = parseCsv(text);
  const headers = Object.keys(rows[0] ?? {});
  const mapping = detectMapping(headers, rows.slice(0, 20));
  return { vehicles: rows.map((r) => mapRow(r, mapping)), mapping };
}

export function csvAdapter(text: string): Vehicle[] {
  return parseCsvFeed(text).vehicles;
}
