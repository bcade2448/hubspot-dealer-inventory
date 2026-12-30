import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { makeDB } from "./dealers.js";
process.env.TOKEN_ENC_KEY = randomBytes(32).toString("base64");

function fakeClient(rows: any[] = []) {
  const inserted: any[] = [];
  return {
    inserted,
    from() {
      return {
        select: (_c: string) => ({
          eq: (_k: string, v: any) => ({ then: (r: any) => r({ data: rows.filter((x) => x.status === "active"), error: null }) }),
          then: (r: any) => r({ data: rows, error: null }),
        }),
        insert: async (row: any) => { inserted.push(row); return { error: null }; },
      };
    },
  };
}

test("listActiveDealers returns active dealers mapped to camelCase", async () => {
  const c = fakeClient([
    { portal_id: 1, status: "active", feed_url: "http://f", feed_format: "csv", hubdb_table_id: "t1", algolia_index: "inventory" },
    { portal_id: 2, status: "installing", feed_url: null, feed_format: "csv", hubdb_table_id: null, algolia_index: null },
  ]);
  const list = await makeDB(c as any).listActiveDealers();
  assert.deepEqual(list, [{ portalId: 1, feedUrl: "http://f", feedFormat: "csv", hubdbTableId: "t1", algoliaIndex: "inventory" }]);
});

test("insertSyncRun writes a row with counts", async () => {
  const c = fakeClient();
  await makeDB(c as any).insertSyncRun(1, { counts: { created: 3 } });
  assert.equal(c.inserted[0].portal_id, 1);
  assert.deepEqual(c.inserted[0].counts, { created: 3 });
});
