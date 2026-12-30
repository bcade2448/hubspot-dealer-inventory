import { test } from "node:test";
import assert from "node:assert/strict";
import { mintTicket, verifyTicket } from "./upload-ticket.js";

process.env.HUBSPOT_CLIENT_SECRET ||= "cs_test_secret";
const NOW = 1_800_000_000_000;

test("a freshly minted ticket names its own portal", () => {
  assert.equal(verifyTicket(mintTicket(12345678, NOW), NOW), 12345678);
});

test("a ticket for one portal cannot be edited to name another", () => {
  const t = mintTicket(12345678, NOW);
  const forged = t.replace("12345678", "99999999");
  assert.equal(verifyTicket(forged, NOW), null, "cross-tenant access via ticket editing");
});

test("a ticket expires, so a leaked uploader URL stops working", () => {
  const t = mintTicket(1, NOW);
  assert.equal(verifyTicket(t, NOW + 14 * 60 * 1000), 1);
  assert.equal(verifyTicket(t, NOW + 16 * 60 * 1000), null);
});

test("a future-dated ticket is refused rather than granting a longer window", () => {
  assert.equal(verifyTicket(mintTicket(1, NOW + 10 * 60 * 1000), NOW), null);
});

test("malformed and unsigned tickets are refused without throwing", () => {
  for (const bad of ["", "1.2.3", "a.b.c.d", "....", "1.2.3.4.5"]) {
    assert.equal(verifyTicket(bad, NOW), null);
  }
});
