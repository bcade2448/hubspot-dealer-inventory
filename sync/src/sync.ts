import { csvAdapter } from "./adapters/csv.js";
import { pushToHubdb, type Http } from "./hubdb.js";
import { indexToAlgolia, type AlgoliaLike } from "./algolia.js";
import type { Vehicle } from "./vehicle.js";

export interface SyncConfig {
  feedUrl: string;
  hubspot: { token: string; tableId: string };
  algolia: { indexName: string };
  adapter?: (raw: string) => Vehicle[];
}

export interface SyncDeps {
  fetchFeed?: (url: string) => Promise<string>;
  http?: Http;
  algoliaIndex: AlgoliaLike;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Feed fetch failed: ${res.status}`);
  return res.text();
}

export async function runSync(cfg: SyncConfig, deps: SyncDeps) {
  const raw = await (deps.fetchFeed ?? fetchText)(cfg.feedUrl);
  const adapter = cfg.adapter ?? csvAdapter;
  const parsed = adapter(raw);
  const vehicles = parsed.filter((v) => Number.isFinite(v.year));
  const skipped = parsed.length - vehicles.length;
  if (vehicles.length === 0) {
    throw new Error(
      `Feed produced 0 usable vehicles (parsed ${parsed.length}, skipped ${skipped} for invalid year) — aborting to avoid mass-unpublishing inventory.`,
    );
  }

  const { manual, ...hub } = await pushToHubdb({ ...cfg.hubspot, http: deps.http }, vehicles);
  // Index feed + hand-managed rows together: replaceAllObjects rewrites the whole index,
  // so omitting manual rows here would delete them from search on every run.
  await indexToAlgolia(deps.algoliaIndex, cfg.algolia.indexName, [...vehicles, ...manual]);

  return { total: vehicles.length, skipped, manual: manual.length, ...hub };
}
