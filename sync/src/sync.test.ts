import { test } from "node:test";
import assert from "node:assert/strict";
import { runSync } from "./sync.js";
import type { Http } from "./hubdb.js";
import type { AlgoliaLike } from "./algolia.js";

const FEED = [
  "vin,year,make,model,category",
  "NEW,2026,International,HX620,truck",
].join("\n");

function fakeHttp(): Http {
  return async (url, init) => {
    const u = String(url);
    if (u.endsWith("/draft")) {
      return new Response(JSON.stringify({ columns: [{ name: "vin" }, { name: "source" }] }), { status: 200 });
    }
    if (u.includes("/rows?")) {
      return new Response(JSON.stringify({ results: [], paging: {} }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  };
}

test("runSync: feed flows to HubDB and Algolia", async () => {
  let indexed: any[] = [];
  const algoliaIndex: AlgoliaLike = {
    async replaceAllObjects({ objects }) { indexed = objects; return {}; },
  };
  const res = await runSync(
    { feedUrl: "http://feed", hubspot: { token: "t", tableId: "42" }, algolia: { indexName: "inv" } },
    { fetchFeed: async () => FEED, http: fakeHttp(), algoliaIndex },
  );
  assert.equal(res.total, 1);
  assert.equal(res.skipped, 0);
  assert.equal(res.created, 1);
  assert.equal(indexed[0].objectID, "NEW");
});

test("runSync: a feed that parses to 0 rows rejects instead of wiping inventory", async () => {
  const algoliaIndex: AlgoliaLike = {
    async replaceAllObjects({ objects }) { return {}; },
  };
  const HEADER_ONLY = "vin,year,make,model,category";
  await assert.rejects(
    () => runSync(
      { feedUrl: "http://feed", hubspot: { token: "t", tableId: "42" }, algolia: { indexName: "inv" } },
      { fetchFeed: async () => HEADER_ONLY, http: fakeHttp(), algoliaIndex },
    ),
  );
});
