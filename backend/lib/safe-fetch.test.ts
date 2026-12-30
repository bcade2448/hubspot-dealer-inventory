import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSafeFeedUrl, safeFetch } from "./safe-fetch.js";

test("public https passes", () => { assertSafeFeedUrl("https://dealer.example.com/feed.csv"); });
for (const bad of [
  "http://dealer.example.com/feed.csv",       // not https
  "https://localhost/feed.csv",
  "https://127.0.0.1/feed.csv",
  "https://10.0.0.5/feed.csv",
  "https://192.168.1.10/feed.csv",
  "https://172.16.5.4/feed.csv",
  "https://169.254.169.254/latest/meta-data", // cloud metadata
  "https://[::1]/feed.csv",
  "https://foo.local/feed.csv",
  "https://user:pass@dealer.example.com/feed", // credentials in URL
  "https://[::ffff:127.0.0.1]/feed.csv",      // IPv4-mapped IPv6 loopback
  "https://[::ffff:169.254.169.254]/feed.csv", // IPv4-mapped IPv6 cloud metadata
  "https://LOCALHOST./feed.csv",               // trailing-dot FQDN
  "https://foo.local./feed.csv",               // trailing-dot FQDN
  "https://[fc00::1]/feed.csv",                // ULA prefix
  "https://[fd00::1]/feed.csv",                // ULA prefix
  "https://[fe80::1]/feed.csv",                // link-local
]) {
  test(`rejects ${bad}`, () => { assert.throws(() => assertSafeFeedUrl(bad)); });
}
test("safeFetch returns text for a safe url", async () => {
  const fake = (async () => ({ ok: true, text: async () => "col\nval" })) as any;
  assert.equal(await safeFetch("https://dealer.example.com/f.csv", fake), "col\nval");
});
test("safeFetch throws on non-ok", async () => {
  const fake = (async () => ({ ok: false, status: 404, text: async () => "" })) as any;
  await assert.rejects(() => safeFetch("https://dealer.example.com/f.csv", fake));
});
test("addresses just outside 172.16/12 are allowed", () => {
  assertSafeFeedUrl("https://172.15.255.255/feed.csv");
  assertSafeFeedUrl("https://172.32.0.0/feed.csv");
});
test("safeFetch rejects an unsafe url without calling fetch", async () => {
  let called = false;
  const spy = (async () => { called = true; return { ok: true, text: async () => "" }; }) as any;
  await assert.rejects(() => safeFetch("https://localhost/feed.csv", spy));
  assert.equal(called, false);
});

test("Basic credentials are sent to the feed host", async () => {
  const seen: any[] = [];
  const fake = (async (u: any, init: any) => { seen.push({ u: String(u), auth: init?.headers?.Authorization }); return new Response("ok", { status: 200 }); }) as any;
  await safeFetch("https://feed.example.com/a.xml", fake, { username: "dealer", password: "s3cret" });
  assert.equal(seen[0].auth, "Basic " + Buffer.from("dealer:s3cret").toString("base64"));
});

test("credentials are NOT forwarded when a feed redirects to another host", async () => {
  const seen: any[] = [];
  const fake = (async (u: any, init: any) => {
    seen.push({ u: String(u), auth: init?.headers?.Authorization });
    if (String(u).includes("feed.example.com")) {
      return new Response("", { status: 302, headers: { location: "https://evil.example.net/steal" } });
    }
    return new Response("ok", { status: 200 });
  }) as any;
  await safeFetch("https://feed.example.com/a.xml", fake, { username: "dealer", password: "s3cret" });
  assert.ok(seen[0].auth, "sent to the host the dealer configured");
  assert.equal(seen[1].auth, undefined, "a redirect must not hand the password to another origin");
});

test("a redirect is re-validated, so it cannot walk onto an internal address", async () => {
  const fake = (async (u: any) => {
    if (String(u).includes("feed.example.com")) {
      return new Response("", { status: 302, headers: { location: "https://127.0.0.1/admin" } });
    }
    return new Response("ok", { status: 200 });
  }) as any;
  await assert.rejects(() => safeFetch("https://feed.example.com/a.xml", fake), /private address/);
});

test("a redirect loop terminates instead of hanging", async () => {
  const fake = (async () => new Response("", { status: 302, headers: { location: "https://feed.example.com/again" } })) as any;
  await assert.rejects(() => safeFetch("https://feed.example.com/a.xml", fake), /too many redirects/);
});

test("same-host redirects still carry the credentials", async () => {
  const seen: any[] = [];
  const fake = (async (u: any, init: any) => {
    seen.push({ auth: init?.headers?.Authorization });
    if (seen.length === 1) return new Response("", { status: 301, headers: { location: "https://feed.example.com/real.xml" } });
    return new Response("ok", { status: 200 });
  }) as any;
  await safeFetch("https://feed.example.com/a.xml", fake, { username: "u", password: "p" });
  assert.ok(seen[1].auth, "a same-origin redirect is still the dealer's own host");
});
