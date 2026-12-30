import { test } from "node:test";
import assert from "node:assert/strict";
import { getSettings, saveSettings, publishInventoryPage, refreshDealerTheme } from "./settings.js";

function fakeDB(overrides: any = {}) {
  const calls: any = { setFeed: null, setStatus: null };
  return {
    calls,
    getDealer: async () => ({ tokens: {}, feedUrl: "https://d/f.csv", feedFormat: "csv", hubdbTableId: "t", algoliaIndex: "inventory_1", status: "active", cmsPageId: null, pagePublished: false }),
    getLastSyncRun: async () => ({ counts: { total: 5 }, finishedAt: "2026-07-24T00:00:00Z", error: null }),
    setFeed: async (p: number, u: string, f: string) => { calls.setFeed = { p, u, f }; },
    setStatus: async (p: number, s: string) => { calls.setStatus = { p, s }; },
    ...overrides,
  } as any;
}

test("getSettings composes dealer + last run", async () => {
  const s = await getSettings(fakeDB(), 1);
  assert.equal(s!.feedUrl, "https://d/f.csv");
  assert.equal(s!.feedFormat, "csv");
  assert.equal(s!.status, "active");
  assert.deepEqual(s!.lastSync!.counts, { total: 5 });
});
test("getSettings returns null for unknown dealer", async () => {
  const s = await getSettings(fakeDB({ getDealer: async () => null }), 1);
  assert.equal(s, null);
});
test("saveSettings persists feed and sets status active", async () => {
  const db = fakeDB();
  await saveSettings(db, 42, { feedUrl: "https://d/new.json", feedFormat: "json" });
  assert.deepEqual(db.calls.setFeed, { p: 42, u: "https://d/new.json", f: "json" });
  assert.deepEqual(db.calls.setStatus, { p: 42, s: "active" });
});
test("getSettings includes page state", async () => {
  const s = await getSettings(fakeDB({ getDealer: async () => ({ tokens: {}, feedUrl: null, feedFormat: "csv", hubdbTableId: "t", algoliaIndex: "i", status: "active", cmsPageId: "page-1", pagePublished: false }) }), 1);
  assert.equal(s!.cmsPageId, "page-1");
  assert.equal(s!.pagePublished, false);
});
test("publishInventoryPage publishes + marks published + returns url", async () => {
  const calls: any = {};
  const r = await publishInventoryPage({
    getDealer: async () => ({ cmsPageId: "page-1" }),
    getToken: async () => "tok",
    publishPage: async (_t: string, _id: string, _now: string) => "https://x/inventory",
    setPagePublished: async (_p: number, b: boolean) => { calls.published = b; },
    now: () => "2026-07-24T00:00:00.000Z",
  } as any, 1);
  assert.equal(r.url, "https://x/inventory");
  assert.equal(calls.published, true);
});
test("publishInventoryPage throws when dealer has no cmsPageId", async () => {
  await assert.rejects(() => publishInventoryPage({
    getDealer: async () => ({ cmsPageId: null }),
    getToken: async () => "tok",
    publishPage: async () => "https://x/inventory",
    setPagePublished: async () => {},
    now: () => "2026-07-24T00:00:00.000Z",
  } as any, 1));
});

test("refreshDealerTheme re-pushes the template with the dealer's own index", async () => {
  const pushed: any[] = [];
  const ok = await refreshDealerTheme({
    getDealer: async () => ({ algoliaIndex: "inventory_12345678", leadFormId: "form-guid-1" }),
    getToken: async () => "tok",
    pushTheme: async (t, i) => { pushed.push({ t, i }); },
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    setLeadFormId: async () => {},
  }, 12345678);
  assert.equal(ok, true);
  assert.deepEqual(pushed, [{ t: "tok", i: "inventory_12345678" }]);
});

test("refreshDealerTheme does nothing when the dealer has no index yet", async () => {
  let called = false;
  const ok = await refreshDealerTheme({
    getDealer: async () => ({ algoliaIndex: null, leadFormId: null }),
    getToken: async () => { called = true; return "tok"; },
    pushTheme: async () => { called = true; },
    ensureLeadForm: async () => { called = true; return "x"; },
    ensureIndexSettings: async () => {},
    setLeadFormId: async () => {},
  }, 1);
  assert.equal(ok, false);
  assert.equal(called, false, "never pushes a page bound to no index");
});

test("getSettings reports that a credential exists but never returns the password", async () => {
  const db = fakeDB({ getDealer: async () => ({
    feedUrl: "https://f.example.com/a.xml", feedFormat: "xml", status: "active",
    cmsPageId: null, pagePublished: false, leadFormId: null,
    feedAuth: { username: "dealer", password: "s3cret" },
  }) });
  const s: any = await getSettings(db as any, 1);
  assert.equal(s.hasFeedAuth, true);
  assert.equal(s.feedAuthUsername, "dealer");
  assert.equal(JSON.stringify(s).includes("s3cret"), false, "a stored password must never reach the browser");
});
