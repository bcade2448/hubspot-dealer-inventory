import { test } from "node:test";
import assert from "node:assert/strict";
import { syncDealer } from "./sync-dealer.js";

test("syncDealer runs sync and logs counts", async () => {
  let cfg: any; const runs: any[] = []; let lastSynced = false;
  const r = await syncDealer({
    getDealer: async () => ({ feedUrl: "http://f", hubdbTableId: "t1", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => "acc",
    runSync: async (c: any) => { cfg = c; return { total: 5, skipped: 0, created: 2, updated: 1, unpublished: 1 }; },
    algoliaIndex: {},
    fetchFeed: async () => "",
    adapterFor: () => (() => []),
    insertSyncRun: async (_p: number, res: any) => { runs.push(res); },
    setLastSync: async () => { lastSynced = true; },
    deactivate: async () => {},
  }, 1);
  assert.equal(cfg.feedUrl, "http://f");
  assert.equal(cfg.hubspot.token, "acc");
  assert.equal(cfg.hubspot.tableId, "t1");
  assert.equal(cfg.algolia.indexName, "inventory_1");
  assert.equal(typeof cfg.adapter, "function");
  assert.deepEqual((r as any).counts, { total: 5, skipped: 0, created: 2, updated: 1, unpublished: 1 });
  assert.deepEqual(runs[0].counts, { total: 5, skipped: 0, created: 2, updated: 1, unpublished: 1 });
  assert.equal(lastSynced, true);
});

test("syncDealer skips when no feed/table", async () => {
  let ran = false;
  let inserted = false;
  const r = await syncDealer({
    getDealer: async () => ({ feedUrl: null, hubdbTableId: null, algoliaIndex: null, feedFormat: "csv" }),
    getToken: async () => "acc",
    runSync: async () => { ran = true; return {} as any; },
    algoliaIndex: {},
    fetchFeed: async () => "",
    adapterFor: () => (() => []),
    insertSyncRun: async () => { inserted = true; },
    setLastSync: async () => {},
    deactivate: async () => {},
  }, 1);
  assert.deepEqual(r, { skipped: true });
  assert.equal(ran, false);
  assert.equal(inserted, false);
});

test("syncDealer skips when feedUrl and hubdbTableId are set but algoliaIndex is missing (no shared-index fallback)", async () => {
  let ran = false;
  let inserted = false;
  const r = await syncDealer({
    getDealer: async () => ({ feedUrl: "http://f", hubdbTableId: "t1", algoliaIndex: null, feedFormat: "csv" }),
    getToken: async () => "acc",
    runSync: async () => { ran = true; return {} as any; },
    algoliaIndex: {},
    fetchFeed: async () => "",
    adapterFor: () => (() => []),
    insertSyncRun: async () => { inserted = true; },
    setLastSync: async () => {},
    deactivate: async () => {},
  }, 1);
  assert.deepEqual(r, { skipped: true });
  assert.equal(ran, false);
  assert.equal(inserted, false);
});

test("syncDealer logs error and rethrows on failure", async () => {
  const runs: any[] = [];
  await assert.rejects(() => syncDealer({
    getDealer: async () => ({ feedUrl: "http://f", hubdbTableId: "t1", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => "acc",
    runSync: async () => { throw new Error("feed 500"); },
    algoliaIndex: {},
    fetchFeed: async () => "",
    adapterFor: () => (() => []),
    insertSyncRun: async (_p: number, res: any) => { runs.push(res); },
    setLastSync: async () => {},
    deactivate: async () => {},
  }, 1));
  assert.match(runs[0].error, /feed 500/);
  assert.equal(runs[0].counts, undefined);
});

test("invalid_grant during token fetch deactivates and does not log a sync_runs error", async () => {
  let inserted = false, deactivated = false;
  const r = await syncDealer({
    getDealer: async () => ({ feedUrl: "https://d/f.csv", hubdbTableId: "t", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => { const e: any = new Error("invalid_grant"); e.code = "invalid_grant"; throw e; },
    runSync: async () => ({ total: 1, skipped: 0, created: 1, updated: 0, unpublished: 0 }),
    algoliaIndex: {}, fetchFeed: async () => "", adapterFor: () => (() => []),
    insertSyncRun: async () => { inserted = true; },
    setLastSync: async () => {},
    deactivate: async () => { deactivated = true; },
  } as any, 1);
  assert.deepEqual(r, { deactivated: true });
  assert.equal(deactivated, true);
  assert.equal(inserted, false);
});

test("a failing setLastSync does not turn a successful sync into a logged error", async () => {
  const inserts: any[] = [];
  const r = await syncDealer({
    getDealer: async () => ({ feedUrl: "https://d/f.csv", hubdbTableId: "t", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => "tok",
    runSync: async () => ({ total: 1, skipped: 0, created: 1, updated: 0, unpublished: 0 }),
    algoliaIndex: {}, fetchFeed: async () => "", adapterFor: () => (() => []),
    insertSyncRun: async (_p: number, res: any) => { inserts.push(res); },
    setLastSync: async () => { throw new Error("db write failed"); },
    deactivate: async () => {},
  } as any, 1);
  assert.deepEqual(r, { counts: { total: 1, skipped: 0, created: 1, updated: 0, unpublished: 0 } });
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].error, undefined);
});

test("every sync reapplies index settings, so the filter sidebar converges without a manual save", async () => {
  const applied: string[] = [];
  const deps: any = {
    getDealer: async () => ({ feedUrl: "https://f/x.csv", hubdbTableId: "1", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => "tok",
    runSync: async () => ({ total: 1, skipped: 0, created: 1, updated: 0, unpublished: 0 }),
    algoliaIndex: {}, fetchFeed: async () => "", adapterFor: () => () => [],
    insertSyncRun: async () => {}, setLastSync: async () => {}, deactivate: async () => {},
    ensureIndexSettings: async (i: string) => { applied.push(i); },
  };
  await syncDealer(deps, 1);
  assert.deepEqual(applied, ["inventory_1"]);
});

test("a settings failure never fails the sync — stale facets beat no inventory", async () => {
  const deps: any = {
    getDealer: async () => ({ feedUrl: "https://f/x.csv", hubdbTableId: "1", algoliaIndex: "inventory_1", feedFormat: "csv" }),
    getToken: async () => "tok",
    runSync: async () => ({ total: 3, skipped: 0, created: 3, updated: 0, unpublished: 0 }),
    algoliaIndex: {}, fetchFeed: async () => "", adapterFor: () => () => [],
    insertSyncRun: async () => {}, setLastSync: async () => {}, deactivate: async () => {},
    ensureIndexSettings: async () => { throw new Error("algolia down"); },
  };
  const r: any = await syncDealer(deps, 1);
  assert.equal(r.counts.total, 3, "the sync still completed");
});
