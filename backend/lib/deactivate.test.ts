import { test } from "node:test";
import assert from "node:assert/strict";
import { deactivateDealer } from "./deactivate.js";

test("sets status uninstalled and deletes the index", async () => {
  const calls: any = {};
  await deactivateDealer({
    getDealer: async () => ({ algoliaIndex: "inventory_7" }),
    setStatus: async (p: number, s: string) => { calls.status = { p, s }; },
    deleteIndex: async (n: string) => { calls.deleted = n; },
  }, 7);
  assert.deepEqual(calls.status, { p: 7, s: "uninstalled" });
  assert.equal(calls.deleted, "inventory_7");
});
test("no index → status only, no delete", async () => {
  let deleted = false;
  await deactivateDealer({
    getDealer: async () => ({ algoliaIndex: null }),
    setStatus: async () => {},
    deleteIndex: async () => { deleted = true; },
  }, 8);
  assert.equal(deleted, false);
});
