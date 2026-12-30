import { test } from "node:test";
import assert from "node:assert/strict";
import { withToken } from "./token.js";

const base = (expiresAt: string) => ({ tokens: { accessToken: "acc", refreshToken: "ref", expiresAt } });

test("returns current token when not near expiry", async () => {
  let refreshed = false;
  const tok = await withToken({
    getDealer: async () => base(new Date(Date.now() + 3600_000).toISOString()),
    setTokens: async () => {},
    refresh: async () => { refreshed = true; return { accessToken: "new", refreshToken: "r2", expiresAt: "x" }; },
  }, 1);
  assert.equal(tok, "acc");
  assert.equal(refreshed, false);
});

test("refreshes + persists when near expiry", async () => {
  let saved: any = null;
  const tok = await withToken({
    getDealer: async () => base(new Date(Date.now() + 30_000).toISOString()), // 30s < 120s skew
    setTokens: async (_p, t) => { saved = t; },
    refresh: async () => ({ accessToken: "new", refreshToken: "r2", expiresAt: "later" }),
  }, 1);
  assert.equal(tok, "new");
  assert.equal(saved.accessToken, "new");
});

test("throws when dealer missing", async () => {
  await assert.rejects(() => withToken({ getDealer: async () => null, setTokens: async () => {}, refresh: async () => ({} as any) }, 9));
});
