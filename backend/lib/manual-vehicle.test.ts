import { test } from "node:test";
import assert from "node:assert/strict";
import { toVehicle, addManualVehicle, InvalidVehicle } from "./manual-vehicle.js";

const GOOD = { vin: "1hTmmaal5eh123456", year: "2026", make: "International", model: "HX620" };

function fake(opts: { hasSource?: boolean; existingVin?: string } = {}) {
  const calls: any[] = [];
  const indexed: any[] = [];
  const http = (async (url: any, init: any) => {
    const u = String(url);
    calls.push({ u, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft")) {
      // Writes are filtered to the table's real columns, so the fake must describe one.
      const columns = ["vin", "stock_number", "year", "make", "model", "condition", "body_type",
        "price", "miles", "fuel_type", "ext_color", "photos", "status", "location_id", "category",
        "specs", "slug", "description", "trim", "msrp", "rebate_price",
        ...(opts.hasSource === false ? [] : ["source"])].map((name) => ({ name }));
      return new Response(JSON.stringify({ columns }), { status: 200 });
    }
    if (u.includes("/rows?vin__eq=")) {
      const hit = opts.existingVin && u.includes(opts.existingVin);
      return new Response(JSON.stringify({ results: hit ? [{ id: "r1" }] : [] }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }) as any;
  const deps = {
    getDealer: async () => ({ hubdbTableId: "42", algoliaIndex: "inventory_12345678" }),
    getToken: async () => "tok",
    saveObject: async (indexName: string, record: any) => { indexed.push({ indexName, record }); },
    http,
  };
  return { deps, calls, indexed };
}

test("a valid vehicle is created, published, and indexed immediately", async () => {
  const { deps, calls, indexed } = fake();
  const r = await addManualVehicle(deps, 12345678, { ...GOOD, price: "$189,000", miles: "4,088", condition: "New", photos: "https://img.example.com/a.jpg\nhttps://img.example.com/b.jpg" });

  assert.equal(r.vin, "1HTMMAAL5EH123456", "VIN is normalised to upper case");
  assert.equal(r.protected, true);

  const create = calls.find((c) => c.method === "POST" && c.u.includes("/rows/draft"));
  assert.equal(create.body.values.source, "manual", "never stamped as feed-owned, or sync would retire it");
  assert.equal(create.body.values.price, 189000, "money formatting is parsed, not stored as text");
  assert.equal(create.body.values.miles, 4088);
  assert.equal(create.body.values.condition, "new");
  assert.equal(create.body.values.photos, "https://img.example.com/a.jpg|https://img.example.com/b.jpg");
  assert.equal(create.body.path, r.slug, "the row path is the page address");

  assert.ok(calls.some((c) => c.u.includes("/draft/publish")), "published, or the page stays a draft");
  assert.equal(indexed.length, 1, "indexed now — the storefront reads Algolia, not HubDB");
  assert.equal(indexed[0].record.objectID, "1HTMMAAL5EH123456");
});

test("a table without the source column still accepts the vehicle but reports it unprotected", async () => {
  const { deps, calls } = fake({ hasSource: false });
  const r = await addManualVehicle(deps, 1, GOOD);
  assert.equal(r.protected, false, "the caller can warn that the next sync will retire this row");
  const create = calls.find((c) => c.method === "POST" && c.u.includes("/rows/draft"));
  assert.ok(!("source" in create.body.values), "never writes a column the table does not have");
});

test("a duplicate VIN is refused rather than publishing a second page for one truck", async () => {
  const { deps } = fake({ existingVin: "1HTMMAAL5EH123456" });
  await assert.rejects(() => addManualVehicle(deps, 1, GOOD), /already in your inventory/);
});

test("required fields are named individually so the dealer knows what to fix", async () => {
  assert.throws(() => toVehicle({ ...GOOD, vin: "" }), /VIN is required/);
  assert.throws(() => toVehicle({ ...GOOD, make: "" }), /Make is required/);
  assert.throws(() => toVehicle({ ...GOOD, model: "" }), /Model is required/);
  assert.throws(() => toVehicle({ ...GOOD, year: "26" }), /four-digit year/);
  assert.throws(() => toVehicle({ ...GOOD, year: "" }), /four-digit year/);
});

test("a malformed VIN is rejected before it becomes a broken page address", () => {
  assert.throws(() => toVehicle({ ...GOOD, vin: "1HTM MAAL5" }), /doesn't look right/);
  assert.throws(() => toVehicle({ ...GOOD, vin: "abc" }), /doesn't look right/);
});

test("photo links must be https because they are rendered directly into the page", () => {
  assert.throws(() => toVehicle({ ...GOOD, photos: "http://img.example.com/a.jpg" }), /must start with https/);
  assert.throws(() => toVehicle({ ...GOOD, photos: "not a url" }), /must start with https/);
  assert.deepEqual(toVehicle({ ...GOOD, photos: "" }).photos, [], "photos are optional");
});

test("optional numbers left blank stay empty rather than becoming zero", () => {
  const v = toVehicle(GOOD);
  assert.equal(v.price, undefined);
  assert.equal(v.miles, undefined);
});

test("InvalidVehicle marks the errors a dealer can fix, so the handler can answer 422", async () => {
  assert.ok(new InvalidVehicle("x") instanceof Error);
  try { toVehicle({ ...GOOD, vin: "" }); } catch (e) { assert.ok(e instanceof InvalidVehicle); }
});
