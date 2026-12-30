import type { Vehicle } from "../../sync/src/vehicle.js";
import { csvAdapter } from "../../sync/src/adapters/csv.js";
import { jsonAdapter } from "../../sync/src/adapters/json.js";
import { xmlAdapter } from "./xml-feed.js";

/** The feed formats a dealer can choose. Keep in step with the Settings dropdown. */
export const FEED_FORMATS = ["csv", "json", "xml"] as const;

/**
 * Single place that maps a stored feed_format to a parser. Each entry point used to choose
 * its own, so adding a format meant remembering every call site — and forgetting one
 * silently parses an XML feed as CSV.
 */
export function adapterFor(format: string): (raw: string) => Vehicle[] {
  switch (format) {
    case "json": return jsonAdapter;
    case "xml": return xmlAdapter;
    default: return csvAdapter;
  }
}
