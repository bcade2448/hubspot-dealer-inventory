import { test } from "node:test";
import assert from "node:assert/strict";
import { ensureIndexSettings, INDEX_SETTINGS } from "./algolia-settings.js";

test("the attributes the storefront filters on are all faceted", () => {
  // Every filter in the sidebar needs its attribute declared here. Without it the facet
  // returns nothing and the filter renders empty — while search still works, so a broken
  // index looks healthy.
  const faceted = INDEX_SETTINGS.attributesForFaceting.map((a) => a.replace(/^\w+\((.*)\)$/, "$1"));
  for (const attr of ["make", "model", "bodyType", "condition", "fuelType", "locationId", "price", "miles", "year"]) {
    assert.ok(faceted.includes(attr), `${attr} is filtered in the UI but not faceted in the index`);
  }
});

test("VIN and stock number are searchable, so a dealer can find one truck by its number", () => {
  const searchable = INDEX_SETTINGS.searchableAttributes.join(" ");
  assert.match(searchable, /vin/);
  assert.match(searchable, /stockNumber/);
  assert.ok(INDEX_SETTINGS.searchableAttributes.indexOf("unordered(vin)") <
    INDEX_SETTINGS.searchableAttributes.indexOf("unordered(description)"),
    "a VIN match must outrank the same text appearing in a description");
});

test("settings are applied to the named index", async () => {
  const calls: any[] = [];
  await ensureIndexSettings({ setSettings: async (i: any) => { calls.push(i); } }, "inventory_12345678");
  assert.equal(calls[0].indexName, "inventory_12345678");
  assert.deepEqual(calls[0].indexSettings.customRanking, ["desc(year)", "asc(price)"]);
});

test("an empty index name is refused rather than configuring the wrong index", async () => {
  await assert.rejects(() => ensureIndexSettings({ setSettings: async () => {} }, ""), /requires an index name/);
});
