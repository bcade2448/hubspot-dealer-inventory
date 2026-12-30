import type { Vehicle } from "../../sync/src/vehicle.js";

export interface SyncDealerDeps {
  getDealer(p: number): Promise<{ feedUrl: string | null; hubdbTableId: string | null; algoliaIndex: string | null; feedFormat: string } | null>;
  getToken(p: number): Promise<string>;
  runSync(cfg: any, deps: any): Promise<{ total: number; skipped: number; created: number; updated: number; unpublished: number }>;
  algoliaIndex: any;
  fetchFeed(url: string): Promise<string>;
  adapterFor(format: string): (raw: string) => Vehicle[];
  insertSyncRun(p: number, result: { counts?: object; error?: string }): Promise<void>;
  setLastSync(p: number): Promise<void>;
  deactivate(p: number): Promise<void>;
  /** Applied before indexing so the filter sidebar converges on its own. */
  ensureIndexSettings?(indexName: string): Promise<void>;
}

export async function syncDealer(deps: SyncDealerDeps, portalId: number): Promise<{ skipped: true } | { counts: object } | { deactivated: true }> {
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.feedUrl || !dealer?.hubdbTableId || !dealer?.algoliaIndex) return { skipped: true };

  // Applied on every run rather than only when a dealer saves settings. An index without
  // attributesForFaceting still accepts records and answers text queries, so nothing looks
  // wrong — but every filter renders empty. Tying the fix to a manual save left dealers who
  // never revisit that tab with a permanently broken sidebar. Idempotent, and never fatal:
  // stale facets are better than a failed sync.
  if (deps.ensureIndexSettings) {
    try {
      await deps.ensureIndexSettings(dealer.algoliaIndex);
    } catch (e: any) {
      console.error("index settings failed", portalId, e?.message ?? e);
    }
  }
  let token: string;
  try {
    token = await deps.getToken(portalId);
  } catch (e: any) {
    if (e?.code === "invalid_grant") { await deps.deactivate(portalId); return { deactivated: true }; }
    throw e;
  }
  try {
    const counts = await deps.runSync(
      {
        feedUrl: dealer.feedUrl,
        hubspot: { token, tableId: dealer.hubdbTableId },
        algolia: { indexName: dealer.algoliaIndex },
        adapter: deps.adapterFor(dealer.feedFormat),
      },
      { algoliaIndex: deps.algoliaIndex, fetchFeed: deps.fetchFeed },
    );
    await deps.insertSyncRun(portalId, { counts });
    try { await deps.setLastSync(portalId); } catch { /* last_sync_at is a non-critical metric; a successful sync must not be reported as failed */ }
    return { counts };
  } catch (e: any) {
    await deps.insertSyncRun(portalId, { error: String(e?.message ?? e) });
    throw e;
  }
}
