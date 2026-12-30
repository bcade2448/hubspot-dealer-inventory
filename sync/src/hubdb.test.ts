import { test } from "node:test";
import assert from "node:assert/strict";
import { pushToHubdb, type Http } from "./hubdb.js";
import type { Vehicle } from "./vehicle.js";

const v = (vin: string): Vehicle => ({
  vin, year: 2026, make: "International", model: "HX620",
  photos: [], status: "available", category: "truck", specs: { engine: "X15" },
});

// The real column set: writes are filtered to what the table actually has, so a fake that
// declares only a few columns would silently drop the rest.
const cols = (withSource: boolean) =>
  ["vin", "stock_number", "year", "make", "model", "condition", "body_type", "price", "miles",
   "fuel_type", "ext_color", "photos", "status", "location_id", "category", "specs", "slug",
   "description", "trim", "msrp", "rebate_price", ...(withSource ? ["source"] : [])].map((name) => ({ name }));
const SCHEMA = (withSource: boolean) => new Response(JSON.stringify({ columns: cols(withSource) }), { status: 200 });

// Fake HubDB: one existing row (VIN "OLD"), records all calls.
function fakeHttp() {
  const calls: { url: string; method?: string; body?: any }[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({
        results: [{ id: "row-old", values: { vin: "OLD", source: "feed" } }], paging: {},
      }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  return { http, calls };
}

test("pushToHubdb: creates new, updates existing, marks missing sold, publishes", async () => {
  const { http, calls } = fakeHttp();
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW"), v("OLD")]);
  assert.deepEqual(res, { created: 1, updated: 1, unpublished: 0, manual: [] });

  const create = calls.find((c) => c.url.includes("/batch/create"));
  assert.equal(create!.body.inputs[0].values.vin, "NEW");
  assert.equal(create!.body.inputs[0].values.slug, "2026-international-hx620-new");
  assert.equal(create!.body.inputs[0].values.specs, JSON.stringify({ engine: "X15" }));
  assert.equal(create!.body.inputs[0].path, "2026-international-hx620-new");
  assert.equal(create!.body.inputs[0].name, "2026 International HX620");

  const update = calls.find((c) => c.url.includes("/batch/update"));
  assert.equal(update!.body.inputs[0].id, "row-old");
  assert.equal(update!.body.inputs[0].path, "2026-international-hx620-old");
  assert.equal(update!.body.inputs[0].name, "2026 International HX620");

  assert.ok(create!.url.includes("/rows/draft/batch/create"), "create hits the DRAFT batch endpoint");
  assert.ok(update!.url.includes("/rows/draft/batch/update"), "update hits the DRAFT batch endpoint");

  assert.ok(calls.some((c) => c.url.includes("/draft/publish")), "table published");
});

test("pushToHubdb: existing VIN absent from feed is marked sold", async () => {
  const { http, calls } = fakeHttp();
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW")]);
  assert.equal(res.unpublished, 1);
  const update = calls.find((c) => c.url.includes("/batch/update"));
  assert.equal(update!.body.inputs[0].id, "row-old");
  assert.equal(update!.body.inputs[0].values.status, "sold");
});

test("pushToHubdb: reads all pages so VINs on later pages are still diffed", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?") && !u.includes("after=")) {
      return new Response(JSON.stringify({ results: [{ id: "row-1", values: { vin: "P1", source: "feed" } }], paging: { next: { after: "CUR" } } }), { status: 200 });
    }
    if (u.includes("/rows?") && u.includes("after=CUR")) {
      return new Response(JSON.stringify({ results: [{ id: "row-2", values: { vin: "P2", source: "feed" } }], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW")]);
  assert.equal(res.unpublished, 2);
  assert.ok(calls.some((c) => c.url.includes("after=CUR")), "second page fetched");
  const update = calls.find((c) => c.url.includes("/batch/update"));
  const soldIds = update.body.inputs.map((i: { id: string }) => i.id).sort();
  assert.deepEqual(soldIds, ["row-1", "row-2"]);
});

test("pushToHubdb: same run updates one existing VIN and marks another sold", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "row-keep", values: { vin: "KEEP", source: "feed" } },
        { id: "row-gone", values: { vin: "GONE", source: "feed" } },
      ], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("KEEP")]);
  assert.deepEqual(res, { created: 0, updated: 1, unpublished: 1, manual: [] });
  const updateCalls = calls.filter((c) => c.url.includes("/batch/update"));
  assert.equal(updateCalls.length, 2, "separate field-update and sold-update calls");
  const fieldUpdate = updateCalls.find((c) => c.body.inputs[0].id === "row-keep");
  assert.equal(fieldUpdate.body.inputs[0].values.vin, "KEEP");
  const soldUpdate = updateCalls.find((c) => c.body.inputs[0].id === "row-gone");
  assert.equal(soldUpdate.body.inputs[0].values.status, "sold");
});

test("a hand-created row survives: not overwritten, not marked sold, returned for indexing", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "row-feed", values: { vin: "FEED", source: "feed" } },
        { id: "row-hand", values: { vin: "HAND", year: 2025, make: "Peterbilt", model: "579", status: "available", category: "truck", photos: "a.jpg|b.jpg", specs: '{"engine":"PACCAR"}' } },
      ], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("FEED")]);

  assert.equal(res.unpublished, 0, "the hand-created row is absent from the feed but must not be marked sold");
  const touchedIds = calls.filter((c) => c.url.includes("/batch/")).flatMap((c) => c.body.inputs.map((i: any) => i.id));
  assert.ok(!touchedIds.includes("row-hand"), "sync never writes to a hand-created row");

  assert.equal(res.manual.length, 1);
  assert.equal(res.manual[0].vin, "HAND");
  assert.deepEqual(res.manual[0].photos, ["a.jpg", "b.jpg"], "photos round-trip from the pipe-delimited cell");
  assert.deepEqual(res.manual[0].specs, { engine: "PACCAR" });
});

test("sync stamps every row it writes as feed-owned", async () => {
  const { http, calls } = fakeHttp();
  await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW"), v("OLD")]);
  const create = calls.find((c) => c.url.includes("/batch/create"));
  assert.equal(create!.body.inputs[0].values.source, "feed");
  const update = calls.find((c) => c.url.includes("/batch/update"));
  assert.equal(update!.body.inputs[0].values.source, "feed");
});

test("invalid hand-typed specs JSON costs that vehicle its facets, not the sync", async () => {
  const http: Http = async (url) => {
    if (String(url).endsWith("/draft")) return SCHEMA(true);
    if (String(url).includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "row-hand", values: { vin: "HAND", year: 2025, make: "X", model: "Y", specs: "{not json" } },
      ], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("FEED")]);
  assert.deepEqual(res.manual[0].specs, {});
});

test("a table with no `source` column keeps the original feed-is-truth behaviour", async () => {
  // Guards the silent-freeze failure: with no column every row reads blank, and treating
  // that as hand-managed would stop the feed updating or retiring anything, with no error.
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(false);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [{ id: "row-old", values: { vin: "OLD" } }], paging: {} }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW")]);
  assert.equal(res.created, 1, "feed rows are still created");
  assert.equal(res.unpublished, 1, "VINs absent from the feed are still retired");
  assert.deepEqual(res.manual, [], "no manual rows are claimed when ownership cannot be expressed");
  const create = calls.find((c) => c.url.includes("/batch/create"));
  assert.ok(!("source" in create!.body.inputs[0].values), "never writes to a column the table does not have");
});

test("VINs are matched case- and whitespace-insensitively, so no duplicate row is created", async () => {
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [{ id: "row-1", values: { vin: " new ", source: "feed" } }], paging: {} }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("NEW")]);
  assert.deepEqual({ c: res.created, u: res.updated, s: res.unpublished }, { c: 0, u: 1, s: 0 },
    "the untidy existing VIN is recognised as the same truck, not a second one");
});

test("a hand-created row with a blank VIN is skipped rather than colliding in the index", async () => {
  const http: Http = async (url) => {
    const u = String(url);
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "r1", values: { vin: "", make: "A" } },
        { id: "r2", values: { make: "B" } },
      ], paging: {} }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("FEED")]);
  assert.deepEqual(res.manual, [], "objectID would be '' for both, silently overwriting one another");
});

test("oversized hand-typed specs are truncated, not allowed to fail the whole index", async () => {
  const http: Http = async (url) => {
    const u = String(url);
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "r1", values: { vin: "HAND", specs: JSON.stringify({ big: "x".repeat(9000), nested: { a: 1 }, ok: "yes" }) } },
      ], paging: {} }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("FEED")]);
  assert.equal(JSON.stringify(res.manual[0].specs).length < 5000, true, "stays inside Algolia's record limit");
  assert.equal("nested" in res.manual[0].specs, false, "non-scalar values are dropped");
});

test("adding the source column to an existing table does not freeze the whole inventory", async () => {
  // Every row reads blank the moment the column appears. Treating them all as hand-managed
  // would stop the feed updating or retiring anything, silently, with healthy-looking counts.
  const calls: any[] = [];
  const http: Http = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "row-a", values: { vin: "KEEP" } },
        { id: "row-b", values: { vin: "GONE" } },
      ], paging: {} }), { status: 200 });
    }
    if (u.includes("/batch/") || u.includes("/draft/publish")) return new Response("{}", { status: 200 });
    return new Response("unmatched", { status: 404 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("KEEP")]);
  assert.equal(res.updated, 1, "a VIN still in the feed keeps being updated");
  assert.equal(res.unpublished, 0, "a row absent from the feed is NOT retired on the migration run");
  assert.deepEqual(res.manual.map((m) => m.vin), ["GONE"], "it is treated as hand-managed and protected");
});

test("once rows are stamped, a blank row is genuinely hand-created and stays protected", async () => {
  const http: Http = async (url) => {
    const u = String(url);
    if (u.endsWith("/draft")) return SCHEMA(true);
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [
        { id: "row-a", values: { vin: "KEEP", source: "feed" } },
        { id: "row-b", values: { vin: "HAND" } },
      ], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
  const res = await pushToHubdb({ token: "t", tableId: "42", http }, [v("KEEP")]);
  assert.equal(res.unpublished, 0, "the hand-created row is never retired");
  assert.deepEqual(res.manual.map((m) => m.vin), ["HAND"]);
});
