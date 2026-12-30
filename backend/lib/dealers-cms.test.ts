import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { makeDB } from "./dealers.js";
import { encrypt } from "./crypto.js";

process.env.TOKEN_ENC_KEY = randomBytes(32).toString("base64");

function fakeClient(row: any = {}) {
  const calls: any = {};
  return {
    calls,
    from() {
      return {
        update(u: any) { return { eq: async (_k: string, _v: any) => { Object.assign(calls, { lastUpdate: u }); return { error: null }; } }; },
        select() { return { eq() { return { maybeSingle: async () => ({ data: row, error: null }) }; } }; },
        upsert: async () => ({ error: null }), insert: async () => ({ error: null }),
      };
    },
  } as any;
}

test("setCmsPage updates cms_page_id", async () => {
  const c = fakeClient();
  await makeDB(c).setCmsPage(1, "page-9");
  assert.deepEqual(c.calls.lastUpdate, { cms_page_id: "page-9" });
});

test("setPagePublished updates page_published", async () => {
  const c = fakeClient();
  await makeDB(c).setPagePublished(1, true);
  assert.deepEqual(c.calls.lastUpdate, { page_published: true });
});

test("getDealer exposes cmsPageId + pagePublished", async () => {
  const encToken = encrypt("test-token");
  const c = fakeClient({ access_token: encToken, refresh_token: encToken, token_expires_at: "t", cms_page_id: "page-9", page_published: true });
  const d = await makeDB(c).getDealer(1);
  assert.equal(d!.cmsPageId, "page-9");
  assert.equal(d!.pagePublished, true);
});
