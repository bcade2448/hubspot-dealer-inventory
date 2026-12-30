import { test } from "node:test";
import assert from "node:assert/strict";
import { listVehicles, updateVehicle, deleteVehicle, InvalidEdit } from "./vehicle-admin.js";

const ROWS = [
  { id: "r1", values: { vin: "AAA111", stock_number: "1001", year: 2026, make: "International", model: "HX", price: 237345, miles: 4088, condition: "new", body_type: "Dump", photos: "https://i/1.jpg|https://i/2.jpg", status: "available", source: "feed" } },
  { id: "r2", values: { vin: "BBB222", stock_number: "1002", year: 2021, make: "Peterbilt", model: "579", price: null, status: "available" } },
];

function fake(rows = ROWS) {
  const calls: any[] = [];
  const saved: any[] = [];
  const deleted: any[] = [];
  const http = (async (url: any, init: any) => {
    const u = String(url);
    calls.push({ u, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (u.endsWith("/draft") && u.includes("/tables/") && !u.includes("/rows")) {
      // Writes are filtered to the table's real columns, so the fake must describe one.
      const names = ["vin", "stock_number", "year", "make", "model", "condition", "body_type",
        "trim", "price", "msrp", "rebate_price", "miles", "fuel_type", "ext_color", "photos",
        "status", "location_id", "category", "specs", "slug", "description", "source"];
      return new Response(JSON.stringify({ columns: names.map((name) => ({ name })) }), { status: 200 });
    }
    if (/\/rows\/[^/]+\/draft$/.test(u) && !init?.method) {
      const id = u.match(/\/rows\/([^/]+)\/draft$/)![1];
      const row = rows.find((r) => r.id === id);
      return row ? new Response(JSON.stringify(row), { status: 200 }) : new Response("no", { status: 404 });
    }
    if (u.includes("/rows/draft?")) return new Response(JSON.stringify({ results: rows, paging: {} }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as any;
  const deps = {
    getDealer: async () => ({ hubdbTableId: "42", algoliaIndex: "inventory_1" }),
    getToken: async () => "tok",
    saveObject: async (i: string, r: any) => { saved.push({ i, r }); },
    deleteObject: async (i: string, id: string) => { deleted.push({ i, id }); },
    http,
  };
  return { deps, calls, saved, deleted };
}

test("lists the dealer's inventory with feed ownership marked", async () => {
  const { deps } = fake();
  const { rows, total } = await listVehicles(deps, 1);
  assert.equal(total, 2);
  assert.equal(rows[0].vin, "AAA111");
  assert.equal(rows[0].manual, false, "a feed-owned row, so editing it will take ownership");
  assert.equal(rows[1].manual, true, "no source stamp means hand-managed");
  assert.deepEqual(rows[0].photos, ["https://i/1.jpg", "https://i/2.jpg"]);
});

test("search spans VIN, stock number, make and model", async () => {
  const { deps } = fake();
  for (const [q, vin] of [["peterbilt", "BBB222"], ["1001", "AAA111"], ["aaa", "AAA111"], ["hx", "AAA111"]] as const) {
    const { rows } = await listVehicles(deps, 1, { query: q });
    assert.equal(rows.length, 1, `"${q}" should match one vehicle`);
    assert.equal(rows[0].vin, vin);
  }
  assert.equal((await listVehicles(deps, 1, { query: "kenworth" })).rows.length, 0);
});

test("editing a feed-owned vehicle takes ownership, so the next sync cannot revert it", async () => {
  const { deps, calls } = fake();
  const r = await updateVehicle(deps, 1, "r1", { price: "$199,000" });
  assert.equal(r.tookOwnership, true);
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.values.source, "manual");
  assert.equal(patch.body.values.price, 199000, "money formatting is parsed, not stored as text");
});

test("editing an already-manual vehicle does not re-report ownership", async () => {
  const { deps } = fake();
  const r = await updateVehicle(deps, 1, "r2", { make: "Kenworth" });
  assert.equal(r.tookOwnership, false, "nothing changed hands, so the panel stays quiet");
});

test("the page address follows a change of year, make or model", async () => {
  const { deps, calls } = fake();
  await updateVehicle(deps, 1, "r1", { model: "HX620" });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.match(patch.body.values.slug, /hx620/);
  assert.equal(patch.body.path, patch.body.values.slug, "or the row and its page would disagree");
});

test("marking a vehicle sold removes it from search rather than leaving it findable", async () => {
  const { deps, saved, deleted } = fake();
  await updateVehicle(deps, 1, "r1", { status: "sold" });
  assert.deepEqual(deleted, [{ i: "inventory_1", id: "AAA111" }]);
  assert.equal(saved.length, 0);
});

test("an ordinary edit is reindexed immediately — the storefront reads Algolia, not HubDB", async () => {
  const { deps, saved } = fake();
  await updateVehicle(deps, 1, "r1", { price: "150000" });
  assert.equal(saved.length, 1);
  assert.equal(saved[0].r.objectID, "AAA111");
  assert.equal(saved[0].r.price, 150000);
});

test("only known fields are writable — an unexpected key cannot reach the row", async () => {
  const { deps } = fake();
  await assert.rejects(() => updateVehicle(deps, 1, "r1", { vin: "HACKED", source: "feed" }), /Nothing was changed/);
});

test("edits are validated with the same rules as the add form", async () => {
  const { deps } = fake();
  await assert.rejects(() => updateVehicle(deps, 1, "r1", { year: "26" }), /four-digit year/);
  await assert.rejects(() => updateVehicle(deps, 1, "r1", { photos: "not-a-url" }), /must start with http/);
  await assert.rejects(() => updateVehicle(deps, 1, "r1", {}), /Nothing was changed/);
});

test("a vehicle deleted underneath the panel reports a refreshable error, not a crash", async () => {
  const { deps } = fake();
  await assert.rejects(() => updateVehicle(deps, 1, "missing", { make: "X" }), InvalidEdit);
});

test("with no source column every row is reported as feed-owned, not manual", async () => {
  // Backwards ownership is worse than none: it would tell a dealer their feed vehicles are
  // protected while the next sync overwrites them.
  const http = (async (url: any) => {
    const u = String(url);
    if (u.endsWith("/draft") && !u.includes("/rows")) return new Response(JSON.stringify({ columns: [{ name: "vin" }] }), { status: 200 });
    if (u.includes("/rows/draft?")) return new Response(JSON.stringify({ results: ROWS, paging: {} }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as any;
  const deps = {
    getDealer: async () => ({ hubdbTableId: "42", algoliaIndex: "i" }),
    getToken: async () => "tok",
    saveObject: async () => {}, deleteObject: async () => {}, http,
  };
  const { rows } = await listVehicles(deps, 1);
  assert.deepEqual(rows.map((r) => r.manual), [false, false]);
});

test("deleting removes the row, republishes, and drops it from search", async () => {
  const { deps, calls, deleted } = fake();
  const r = await deleteVehicle(deps, 1, "r2");
  assert.equal(r.vin, "BBB222");
  assert.ok(calls.some((c) => c.method === "DELETE" && c.u.includes("/rows/r2/draft")));
  assert.ok(calls.some((c) => c.u.includes("/draft/publish")), "or the page stays live");
  assert.deepEqual(deleted, [{ i: "inventory_1", id: "BBB222" }], "or it stays findable and links to a dead page");
});

test("deleting a feed-owned vehicle reports that the feed will bring it back", async () => {
  const { deps } = fake();
  const r = await deleteVehicle(deps, 1, "r1");
  assert.equal(r.willReturnFromFeed, true, "its VIN is still in the feed, so the next sync recreates it");
});

test("deleting a hand-managed vehicle is final and says so", async () => {
  const { deps } = fake();
  const r = await deleteVehicle(deps, 1, "r2");
  assert.equal(r.willReturnFromFeed, false);
});

test("deleting an already-removed vehicle reports a refreshable error", async () => {
  const { deps } = fake();
  await assert.rejects(() => deleteVehicle(deps, 1, "missing"), InvalidEdit);
});

test("removing every photo clears them rather than being treated as no change", async () => {
  const { deps, calls } = fake();
  await updateVehicle(deps, 1, "r1", { photos: [] });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.values.photos, "", "an empty list is a deliberate edit, not a missing field");
});

test("photos arrive as an ordered list, so the first stays the main photo", async () => {
  const { deps, calls, saved } = fake();
  await updateVehicle(deps, 1, "r1", { photos: ["https://i/2.jpg", "https://i/1.jpg"] });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.values.photos, "https://i/2.jpg|https://i/1.jpg", "order is preserved");
  assert.equal(saved[0].r.photos[0], "https://i/2.jpg", "and carries into search");
});

test("an edit to a table lacking the newer columns writes what it can rather than failing", async () => {
  // HubDB rejects the entire row when it names an unknown column, so a table provisioned
  // before trim/msrp/rebate_price existed would 400 on every save.
  const older = (async (url: any, init: any) => {
    const u = String(url);
    if (u.endsWith("/draft") && u.includes("/tables/") && !u.includes("/rows")) {
      return new Response(JSON.stringify({ columns: [{ name: "vin" }, { name: "price" }, { name: "slug" }, { name: "source" }] }), { status: 200 });
    }
    if (/\/rows\/[^/]+\/draft$/.test(u) && !init?.method) return new Response(JSON.stringify(ROWS[0]), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as any;
  const calls: any[] = [];
  const wrapped = (async (u: any, init: any) => { calls.push({ u: String(u), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined }); return older(u, init); }) as any;
  const deps = {
    getDealer: async () => ({ hubdbTableId: "42", algoliaIndex: "i" }),
    getToken: async () => "tok", saveObject: async () => {}, deleteObject: async () => {}, http: wrapped,
  };
  await updateVehicle(deps, 1, "r1", { price: "150000", trim: "Premium", msrp: "210000" });
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.values.price, 150000, "the column that exists is written");
  assert.ok(!("trim" in patch.body.values), "and the ones that do not are omitted, not sent and rejected");
  assert.ok(!("msrp" in patch.body.values));
});
