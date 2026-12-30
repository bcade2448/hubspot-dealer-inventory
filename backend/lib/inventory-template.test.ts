import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { detectMapping } from "../../sync/src/adapters/field-map.js";

// The template we hand dealers must map 100% — a header the mapper cannot place would
// recreate exactly the guessing game the download exists to end.
test("every column in the downloadable CSV template maps cleanly, none guessed", () => {
  const csv = readFileSync(fileURLToPath(new URL("../public/inventory-template.csv", import.meta.url)), "utf8");
  const headers = csv.split("\n")[0].split(",");
  const m = detectMapping(headers);
  assert.deepEqual(m.missing, [], "required/important fields all present");
  assert.deepEqual(m.guessed, [], "every header is an exact alias, not a value-based guess");
  const mapped = new Set([...Object.values(m.fields), ...m.photoColumns]);
  const unmapped = headers.filter((h) => !mapped.has(h));
  assert.deepEqual(unmapped, [], "no header falls through unmapped");
  assert.equal(m.photoColumns.length, 3, "Photo1..Photo3 recognized as photo columns");
  for (const f of ["trim", "msrp", "rebatePrice", "description", "locationId"] as const) {
    assert.ok(m.fields[f], `${f} is mapped`);
  }
});
