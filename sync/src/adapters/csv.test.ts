import { test } from "node:test";
import assert from "node:assert/strict";
import { csvAdapter } from "./csv.js";

const feed = [
  "vin,year,make,model,condition,body_type,price,miles,fuel_type,ext_color,category,photos,location_id,engine,horsepower,rear_axle_ratio",
  'SAMPLE00000000001,2026,International,HX620,New,DUMP,189000,4088,Diesel,GREY,truck,http://img/1.jpg|http://img/2.jpg,loc1,X15,565,4.89',
].join("\n");

test("csvAdapter: maps core columns to typed fields", () => {
  const [v] = csvAdapter(feed);
  assert.equal(v.vin, "SAMPLE00000000001");
  assert.equal(v.year, 2026);
  assert.equal(v.price, 189000);
  assert.equal(v.miles, 4088);
  assert.equal(v.bodyType, "DUMP");
  assert.equal(v.status, "available");
  assert.deepEqual(v.photos, ["http://img/1.jpg", "http://img/2.jpg"]);
});

test("csvAdapter: non-core columns land in specs", () => {
  const [v] = csvAdapter(feed);
  assert.deepEqual(v.specs, { engine: "X15", horsepower: "565", rear_axle_ratio: "4.89" });
});

test("csvAdapter: empty non-core columns are excluded from specs", () => {
  const [v] = csvAdapter("vin,year,make,model,category,engine,horsepower\nA,2026,International,HX620,truck,X15,");
  assert.deepEqual(v.specs, { engine: "X15" });
});

test("csvAdapter: missing optional fields become undefined and photos defaults to []", () => {
  const [v] = csvAdapter("vin,year,make,model,category\nA,2026,International,HX620,truck");
  assert.equal(v.price, undefined);
  assert.equal(v.miles, undefined);
  assert.equal(v.stockNumber, undefined);
  assert.deepEqual(v.photos, []);
});

test("csvAdapter: prototype-polluting column names are not added to specs", () => {
  const [v] = csvAdapter("vin,year,make,model,category,constructor,prototype\nA,2026,International,HX620,truck,evil,bad");
  assert.equal(Object.hasOwn(v.specs, "constructor"), false);
  assert.equal(Object.hasOwn(v.specs, "prototype"), false);
});
