import { test } from "node:test";
import assert from "node:assert/strict";
import { handleInstall } from "./install.js";

test("handleInstall exchanges, stores, provisions, activates", async () => {
  const events: string[] = [];
  const calls: any = { tableIdSeen: null };
  const db = {
    upsertDealer: async (p: number) => { events.push(`upsert:${p}`); },
    getDealer: async () => null,
    setHubdbTableId: async (p: number, id: string) => { events.push(`table:${p}:${id}`); },
    setLeadFormId: async () => {}, setAlgoliaIndex: async (p: number, name: string) => { events.push(`algolia:${p}:${name}`); },
    setStatus: async (p: number, s: string) => { events.push(`status:${p}:${s}`); },
    setCmsPage: async (p: number, id: string) => { events.push(`cmsPage:${p}:${id}`); },
  };
  const portal = await handleInstall({
    exchange: async (code: string) => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z", _code: code } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async (_tok: string) => "tbl-9",
    pushTheme: async (_tok: string) => {},
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async (_tok: string, tableId: string) => { calls.tableIdSeen = tableId; return "page-1"; },
  }, "code123");
  assert.equal(portal, 77);
  assert.equal(calls.tableIdSeen, "tbl-9");
  assert.deepEqual(events, ["upsert:77", "table:77:tbl-9", "algolia:77:inventory_77", "cmsPage:77:page-1", "status:77:active"]);
});

test("handleInstall sets status error and rethrows when provisioning fails", async () => {
  const events: string[] = [];
  const db = {
    upsertDealer: async (p: number) => { events.push(`upsert:${p}`); },
    getDealer: async () => null,
    setHubdbTableId: async () => { events.push(`table`); },
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => { events.push(`algolia`); },
    setStatus: async (p: number, s: string) => { events.push(`status:${p}:${s}`); },
    setCmsPage: async () => { events.push(`cmsPage`); },
  };
  await assert.rejects(() => handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async () => { throw new Error("hubdb boom"); },
    pushTheme: async () => {},
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => "page-x",
  }, "code123"));
  assert.deepEqual(events, ["upsert:77", "status:77:error"]);
});

test("install sets status error and rethrows when page provisioning fails", async () => {
  const events: string[] = [];
  const db = {
    upsertDealer: async (p: number) => { events.push(`upsert:${p}`); },
    getDealer: async () => ({ hubdbTableId: "t", algoliaIndex: "inventory_77", cmsPageId: null }),
    setHubdbTableId: async () => { events.push(`table`); },
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => { events.push(`algolia`); },
    setStatus: async (p: number, s: string) => { events.push(`status:${p}:${s}`); },
    setCmsPage: async () => { events.push(`cmsPage`); },
  };
  await assert.rejects(() => handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async () => "new-tbl",
    pushTheme: async () => { throw new Error("push boom"); },
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => "page-x",
  }, "code123"));
  assert.deepEqual(events, ["upsert:77", "status:77:error"]);
});

test("handleInstall skips provisioning when table already exists (idempotent re-install)", async () => {
  const events: string[] = [];
  let provisioned = false;
  const db = {
    upsertDealer: async (p: number) => { events.push(`upsert:${p}`); },
    getDealer: async () => ({ hubdbTableId: "existing-tbl", algoliaIndex: "inventory_77", cmsPageId: "existing-page" }),
    setHubdbTableId: async () => { events.push(`table`); },
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => { events.push(`algolia`); },
    setStatus: async (p: number, s: string) => { events.push(`status:${p}:${s}`); },
    setCmsPage: async () => { events.push(`cmsPage`); },
  };
  const portal = await handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async () => { provisioned = true; return "new-tbl"; },
    pushTheme: async () => { events.push(`pushTheme`); },
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => { events.push(`createPage`); return "new-page"; },
  }, "code123");
  assert.equal(portal, 77);
  assert.equal(provisioned, false);            // did NOT re-provision
  assert.deepEqual(events, ["upsert:77", "status:77:active"]);  // no table write, no algolia write, no page write
});

test("handleInstall provisions a per-dealer algolia index on fresh install (no existing index)", async () => {
  let setAlgoliaCalledWith: [number, string] | null = null;
  const db = {
    upsertDealer: async () => {},
    getDealer: async () => null,
    setHubdbTableId: async () => {},
    setLeadFormId: async () => {}, setAlgoliaIndex: async (p: number, name: string) => { setAlgoliaCalledWith = [p, name]; },
    setStatus: async () => {},
    setCmsPage: async () => {},
  };
  const portal = await handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 123,
    db: db as any,
    provisionTable: async () => "tbl-x",
    pushTheme: async () => {},
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => "page-x",
  }, "code123");
  assert.equal(portal, 123);
  assert.deepEqual(setAlgoliaCalledWith, [123, "inventory_123"]);
});

test("handleInstall does NOT re-provision algolia index when dealer already has one (idempotent)", async () => {
  let setAlgoliaCalled = false;
  const db = {
    upsertDealer: async () => {},
    getDealer: async () => ({ hubdbTableId: "existing-tbl", algoliaIndex: "inventory_123", cmsPageId: "existing-page" }),
    setHubdbTableId: async () => {},
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => { setAlgoliaCalled = true; },
    setStatus: async () => {},
    setCmsPage: async () => {},
  };
  await handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 123,
    db: db as any,
    provisionTable: async () => "new-tbl",
    pushTheme: async () => {},
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => "page-x",
  }, "code123");
  assert.equal(setAlgoliaCalled, false);
});

test("install provisions theme + bound page and stores the page id (idempotent)", async () => {
  const calls: any = { pushTheme: 0, createPage: 0, cmsPage: null, createPageArgs: null };
  const db = {
    upsertDealer: async () => {},
    getDealer: async () => ({ hubdbTableId: "t", algoliaIndex: "inventory_77", cmsPageId: null }),
    setHubdbTableId: async () => {},
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => {},
    setStatus: async () => {},
    setCmsPage: async (_p: number, id: string) => { calls.cmsPage = id; },
  };
  const portal = await handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async () => "new-tbl",
    pushTheme: async (_tok: string) => { calls.pushTheme++; },
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async (_tok: string, tableId: string) => { calls.createPage++; calls.createPageArgs = tableId; return "page-7"; },
  }, "code123");
  assert.equal(portal, 77);
  assert.equal(calls.pushTheme, 1);
  assert.equal(calls.createPage, 1);
  assert.equal(calls.createPageArgs, "t");
  assert.equal(calls.cmsPage, "page-7");
});

test("install skips page provisioning when cms_page_id already exists", async () => {
  const calls: any = { pushTheme: 0, createPage: 0 };
  const db = {
    upsertDealer: async () => {},
    getDealer: async () => ({ hubdbTableId: "t", algoliaIndex: "inventory_77", cmsPageId: "existing" }),
    setHubdbTableId: async () => {},
    setLeadFormId: async () => {}, setAlgoliaIndex: async () => {},
    setStatus: async () => {},
    setCmsPage: async () => {},
  };
  await handleInstall({
    exchange: async () => ({ accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" } as any),
    portalIdFromToken: async () => 77,
    db: db as any,
    provisionTable: async () => "new-tbl",
    pushTheme: async () => { calls.pushTheme++; },
    ensureLeadForm: async () => "form-guid-1",
    ensureIndexSettings: async () => {},
    createPage: async () => { calls.createPage++; return "x"; },
  }, "code123");
  assert.equal(calls.pushTheme, 0);
  assert.equal(calls.createPage, 0);
});
