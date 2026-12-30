// sync/src/adapters/json.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonAdapter } from "./json.js";

test("maps an array of vehicle objects", () => {
  const raw = JSON.stringify([
    { vin: "A1", year: 2020, make: "Freightliner", model: "Cascadia", price: 90000, photos: ["u1", "u2"], mpg: "7" },
  ]);
  const [v] = jsonAdapter(raw);
  assert.equal(v.vin, "A1");
  assert.equal(v.year, 2020);
  assert.equal(v.make, "Freightliner");
  assert.equal(v.model, "Cascadia");
  assert.equal(v.price, 90000);
  assert.deepEqual(v.photos, ["u1", "u2"]);
  assert.equal(v.status, "available");
  assert.equal(v.category, "truck");
  assert.equal(v.specs.mpg, "7"); // non-core field lands in specs
});
test("accepts { vehicles: [...] } and pipe-string photos", () => {
  const raw = JSON.stringify({ vehicles: [{ vin: "B2", year: 2019, make: "Kenworth", model: "T680", photos: "p1|p2" }] });
  const [v] = jsonAdapter(raw);
  assert.equal(v.vin, "B2");
  assert.deepEqual(v.photos, ["p1", "p2"]);
});
test("throws on non-array/non-vehicles JSON", () => {
  assert.throws(() => jsonAdapter(JSON.stringify({ nope: true })));
});
test("dangerous keys are not copied into specs", () => {
  const raw = '[{"vin":"C1","year":2021,"make":"M","model":"X","__proto__":{"bad":true},"constructor":"nope"}]';
  const [v] = jsonAdapter(raw);
  assert.equal((v.specs as any).__proto__ === Object.prototype || !Object.prototype.hasOwnProperty.call(v.specs, "__proto__"), true);
  assert.equal(Object.prototype.hasOwnProperty.call(v.specs, "constructor"), false);
  assert.equal((({}) as any).bad, undefined); // global prototype not polluted
});
test("missing or non-numeric year yields a non-finite year (no throw)", () => {
  const [a] = jsonAdapter('[{"vin":"D1","make":"M","model":"X"}]');       // missing year
  const [b] = jsonAdapter('[{"vin":"D2","year":"notayear","make":"M","model":"X"}]');
  assert.equal(Number.isFinite(a.year), false);
  assert.equal(Number.isFinite(b.year), false);
});
