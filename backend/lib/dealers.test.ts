import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { makeDB } from "./dealers.js";

process.env.TOKEN_ENC_KEY = randomBytes(32).toString("base64");
const tokens = { accessToken: "acc", refreshToken: "ref", expiresAt: "2026-01-01T00:00:00Z" };

function fakeClient() {
  const rows: Record<string, any> = {};
  return {
    _rows: rows,
    from() {
      return {
        upsert: async (row: any) => { rows[row.portal_id] = { ...rows[row.portal_id], ...row }; return { error: null }; },
        update: (row: any) => ({ eq: async (_k: string, v: any) => { rows[v] = { ...rows[v], ...row }; return { error: null }; } }),
        select: () => ({ eq: (_k: string, v: any) => ({ maybeSingle: async () => ({ data: rows[v] ?? null, error: null }) }) }),
      };
    },
  };
}

test("upsert encrypts tokens; getDealer decrypts them", async () => {
  const c = fakeClient();
  const db = makeDB(c as any);
  await db.upsertDealer(42, tokens);
  assert.notEqual(c._rows[42].access_token, "acc"); // stored encrypted
  const got = await db.getDealer(42);
  assert.deepEqual(got!.tokens, tokens);
});

test("getDealer returns null when missing", async () => {
  const db = makeDB(fakeClient() as any);
  assert.equal(await db.getDealer(99), null);
});

test("upsert encrypts BOTH token fields", async () => {
  const c = fakeClient();
  await makeDB(c as any).upsertDealer(42, tokens);
  assert.notEqual(c._rows[42].access_token, "acc");
  assert.notEqual(c._rows[42].refresh_token, "ref");
});

test("setTokens encrypts on write and getDealer reads them back", async () => {
  const c = fakeClient();
  const db = makeDB(c as any);
  await db.upsertDealer(42, tokens);
  await db.setTokens(42, { ...tokens, accessToken: "acc2" });
  assert.notEqual(c._rows[42].access_token, "acc2");
  const got = await db.getDealer(42);
  assert.equal(got!.tokens.accessToken, "acc2");
});
