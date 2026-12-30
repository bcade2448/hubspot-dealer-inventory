import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify, type Vehicle } from "./vehicle.js";

const base: Vehicle = {
  vin: "SAMPLE00000000001", year: 2026, make: "International", model: "HX620",
  photos: [], status: "available", category: "truck", specs: {},
};

test("slugify: year-make-model-vin, lowercased and dashed", () => {
  assert.equal(slugify(base), "2026-international-hx620-sample00000000001");
});

test("slugify: collapses non-alphanumerics and trims dashes", () => {
  assert.equal(slugify({ ...base, model: "HX 620 / XL" }),
    "2026-international-hx-620-xl-sample00000000001");
});
