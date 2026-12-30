import type { Vehicle } from "./vehicle.js";

/** Marks a row as owned by the automated feed sync. Anything else is hand-managed. */
export const FEED_SOURCE = "feed";

export interface ExistingRow {
  vin: string;
  /** The row's `source` value. Blank/absent means hand-created, so it is protected. */
  source?: string;
}

export interface SyncDiff {
  toUpsert: Vehicle[];
  toUnpublishVins: string[];
}

/**
 * A row belongs to the feed only if sync explicitly stamped it. Blank is deliberately
 * NOT treated as feed-owned: a dealer adding a row in HubDB's editor leaves `source`
 * empty, and defaulting that to "feed" would mark their vehicle sold on the next run.
 * A table with no `source` column at all is handled upstream in pushToHubdb, which falls
 * back to the original feed-is-truth behaviour rather than classifying everything manual.
 */
export function isFeedOwned(source?: string): boolean {
  return source === FEED_SOURCE;
}

export function diffInventory(feed: Vehicle[], existing: ExistingRow[]): SyncDiff {
  const feedVins = new Set(feed.map((v) => v.vin));
  const manualVins = new Set(existing.filter((r) => !isFeedOwned(r.source)).map((r) => r.vin));
  return {
    // On a VIN collision the hand-entered row wins — an automated job must never
    // overwrite something a person typed. The dealer resolves it by deleting their row.
    toUpsert: feed.filter((v) => !manualVins.has(v.vin)),
    toUnpublishVins: existing
      .filter((r) => isFeedOwned(r.source) && !feedVins.has(r.vin))
      .map((r) => r.vin),
  };
}
