import { test } from "node:test";
import assert from "node:assert/strict";
import { diffInventory, FEED_SOURCE } from "./diff.js";
import type { Vehicle } from "./vehicle.js";

const v = (vin: string): Vehicle => ({
  vin, year: 2026, make: "International", model: "HX620",
  photos: [], status: "available", category: "truck", specs: {},
});
const feedRow = (vin: string) => ({ vin, source: FEED_SOURCE });
const manualRow = (vin: string) => ({ vin, source: "manual" });

test("diffInventory: all feed vehicles are upserted", () => {
  const d = diffInventory([v("A"), v("B")], [feedRow("A")]);
  assert.deepEqual(d.toUpsert.map((x) => x.vin), ["A", "B"]);
});

test("diffInventory: feed-owned VINs absent from feed are unpublished", () => {
  const d = diffInventory([v("A")], [feedRow("A"), feedRow("B"), feedRow("C")]);
  assert.deepEqual(d.toUnpublishVins, ["B", "C"]);
});

test("diffInventory: nothing to unpublish when feed covers all existing", () => {
  const d = diffInventory([v("A"), v("B")], [feedRow("A"), feedRow("B")]);
  assert.deepEqual(d.toUnpublishVins, []);
});

test("a hand-created row is never marked sold, even though the feed does not contain it", () => {
  const d = diffInventory([v("A")], [feedRow("A"), manualRow("HAND")]);
  assert.deepEqual(d.toUnpublishVins, [], "manual rows are invisible to the unpublish pass");
});

test("a row with a blank source counts as manual and is protected", () => {
  const d = diffInventory([v("A")], [feedRow("A"), { vin: "HAND" }, { vin: "HAND2", source: "" }]);
  assert.deepEqual(d.toUnpublishVins, [], "blank source must not be treated as feed-owned");
});

test("on a VIN collision the manual row wins and the feed vehicle is skipped", () => {
  const d = diffInventory([v("A"), v("DUP")], [manualRow("DUP")]);
  assert.deepEqual(d.toUpsert.map((x) => x.vin), ["A"], "feed does not overwrite the hand-entered row");
  assert.deepEqual(d.toUnpublishVins, []);
});
