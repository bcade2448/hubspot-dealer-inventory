import { test } from "node:test";
import assert from "node:assert/strict";
import { exchangeCode, refresh, type Http } from "./oauth.js";

const cfg = { clientId: "id", clientSecret: "sec", redirectUri: "https://x/cb" };
function http(capture: any[]): Http {
  return async (url, init) => {
    capture.push({ url: String(url), body: String(init?.body) });
    return new Response(JSON.stringify({ access_token: "acc", refresh_token: "ref", expires_in: 1800 }), { status: 200 });
  };
}

test("exchangeCode posts grant_type=authorization_code and maps tokens", async () => {
  const calls: any[] = [];
  const t = await exchangeCode({ ...cfg, http: http(calls) }, "the-code");
  assert.ok(calls[0].url.includes("/oauth/v1/token"));
  assert.ok(calls[0].body.includes("grant_type=authorization_code"));
  assert.ok(calls[0].body.includes("code=the-code"));
  assert.ok(calls[0].body.includes("client_id=id"));
  assert.ok(calls[0].body.includes("client_secret=sec"));
  assert.equal(t.accessToken, "acc");
  assert.equal(t.refreshToken, "ref");
  assert.ok(Date.parse(t.expiresAt) > Date.now());
});

test("refresh posts grant_type=refresh_token", async () => {
  const calls: any[] = [];
  await refresh({ ...cfg, http: http(calls) }, "ref");
  assert.ok(calls[0].body.includes("grant_type=refresh_token"));
  assert.ok(calls[0].body.includes("refresh_token=ref"));
});

test("non-200 throws", async () => {
  const bad: Http = async () => new Response("nope", { status: 400 });
  await assert.rejects(() => exchangeCode({ ...cfg, http: bad }, "c"));
});

test("malformed token response throws", async () => {
  const bad: Http = async () => new Response(JSON.stringify({ nope: true }), { status: 200 });
  await assert.rejects(() => exchangeCode({ ...cfg, http: bad }, "c"));
});

test("refresh tags invalid_grant errors with code", async () => {
  const http: Http = async () => ({ ok: false, status: 400, text: async () => `{"error":"invalid_grant","message":"..."}` } as any);
  await assert.rejects(() => refresh({ ...cfg, http }, "rt"), (e: any) => e.code === "invalid_grant");
});

test("refresh does NOT tag unrelated errors", async () => {
  const http: Http = async () => ({ ok: false, status: 500, text: async () => `{"error":"server_error"}` } as any);
  await assert.rejects(() => refresh({ ...cfg, http }, "rt"), (e: any) => e.code === undefined);
});

test("refresh error message does not include the response body", async () => {
  const http: Http = async () => ({ ok: false, status: 400, text: async () => `SENSITIVE_ECHO invalid_grant` } as any);
  await assert.rejects(() => refresh({ ...cfg, http }, "rt"), (e: any) => !/SENSITIVE_ECHO/.test(e.message));
});

test("refresh tags HubSpot BAD_REFRESH_TOKEN revocation as invalid_grant", async () => {
  const http: Http = async () => ({ ok: false, status: 400, text: async () => `{"status":"BAD_REFRESH_TOKEN","message":"..."}` } as any);
  await assert.rejects(() => refresh({ ...cfg, http }, "rt"), (e: any) => e.code === "invalid_grant");
});
