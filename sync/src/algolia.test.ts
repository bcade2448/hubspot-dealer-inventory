import { test } from "node:test";
import assert from "node:assert/strict";
import { toAlgoliaRecord, indexToAlgolia, type AlgoliaLike } from "./algolia.js";
import type { Vehicle } from "./vehicle.js";

const v = (vin: string, status: "available" | "sold" = "available"): Vehicle => ({
  vin, year: 2026, make: "International", model: "HX620",
  photos: [], status, category: "truck", specs: { engine: "X15", horsepower: "565" },
});

test("toAlgoliaRecord: objectID is VIN and specs become spec_ facets", () => {
  const r = toAlgoliaRecord(v("ABC"));
  assert.equal(r.objectID, "ABC");
  assert.equal(r.slug, "2026-international-hx620-abc");
  assert.equal(r.spec_engine, "X15");
  assert.equal(r.spec_horsepower, "565");
});

test("indexToAlgolia: sold vehicles are excluded", async () => {
  let captured: Record<string, any>[] = [];
  const index: AlgoliaLike = {
    async replaceAllObjects({ objects }) { captured = objects; return {}; },
  };
  await indexToAlgolia(index, "inv", [v("A"), v("B", "sold")]);
  assert.deepEqual(captured.map((o) => o.objectID), ["A"]);
});

test("indexToAlgolia: all-sold input clears the index via replaceAllObjects", async () => {
  let captured: Record<string, any>[] | undefined;
  const index: AlgoliaLike = {
    async replaceAllObjects({ objects }) { captured = objects; return {}; },
  };
  await indexToAlgolia(index, "inv", [v("A", "sold"), v("B", "sold")]);
  assert.deepEqual(captured, []);
});
