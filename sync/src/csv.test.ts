import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "./csv.js";

test("parseCsv: header + rows into objects", () => {
  const rows = parseCsv("vin,make\nABC,International\nDEF,Kenworth");
  assert.deepEqual(rows, [
    { vin: "ABC", make: "International" },
    { vin: "DEF", make: "Kenworth" },
  ]);
});

test("parseCsv: quoted field with embedded comma and doubled quote", () => {
  const rows = parseCsv('vin,description\nABC,"20K FRONT AXLE, 46K REAR; ""HD"""');
  assert.equal(rows[0].description, '20K FRONT AXLE, 46K REAR; "HD"');
});

test("parseCsv: handles CRLF line endings", () => {
  const rows = parseCsv("vin,make\r\nABC,International");
  assert.equal(rows[0].make, "International");
});
