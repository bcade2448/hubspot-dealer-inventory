// backend/lib/hubspot-signature.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { verifyHubSpotSignature } from "./hubspot-signature.js";

const SECRET = "cs_test_secret";
function sign(method: string, uri: string, body: string, ts: string) {
  return crypto.createHmac("sha256", SECRET).update(`${method}${uri}${body}${ts}`).digest("base64");
}
const NOW = 1_700_000_000_000;
const TS = String(NOW);
const URI = "https://api.example.com/api/settings?portalId=42";

test("valid signature passes", () => {
  const sig = sign("POST", URI, `{"feedUrl":"x"}`, TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "POST", uri: URI, rawBody: `{"feedUrl":"x"}`, signature: sig, timestamp: TS }, NOW), true);
});
test("tampered portalId in uri fails", () => {
  const sig = sign("POST", URI, "", TS);
  const evil = "https://api.example.com/api/settings?portalId=99";
  assert.equal(verifyHubSpotSignature(SECRET, { method: "POST", uri: evil, rawBody: "", signature: sig, timestamp: TS }, NOW), false);
});
test("stale timestamp fails", () => {
  const sig = sign("GET", URI, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: URI, rawBody: "", signature: sig, timestamp: TS }, NOW + 300_001), false);
});
test("length-mismatched signature does not throw, returns false", () => {
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: URI, rawBody: "", signature: "short", timestamp: TS }, NOW), false);
});
test("missing secret fails closed", () => {
  const sig = sign("GET", URI, "", TS);
  assert.equal(verifyHubSpotSignature("", { method: "GET", uri: URI, rawBody: "", signature: sig, timestamp: TS }, NOW), false);
});
test("percent-encoded reserved chars are decoded before hashing, in the path AND the query", () => {
  const decodedUri = "https://api.example.com/a:b?x=1&e=a@b.com";   // what HubSpot signed
  const encodedUri = "https://api.example.com/a%3Ab?x=1&e=a%40b.com"; // what arrives on the wire
  const sig = sign("GET", decodedUri, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: encodedUri, rawBody: "", signature: sig, timestamp: TS }, NOW), true);
});

// Regression: the shape of a real settings request that once failed
// verification. HubSpot appends userEmail and signs it decoded; it arrives encoded.
test("verifies a real HubSpot settings request whose userEmail arrives percent-encoded", () => {
  const wire = "https://api.example.com/api/settings?appId=1111111&portalId=12345678&userEmail=user%40example.com&userId=2222222";
  const signed = "https://api.example.com/api/settings?appId=1111111&portalId=12345678&userEmail=user@example.com&userId=2222222";
  const sig = sign("GET", signed, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: wire, rawBody: "", signature: sig, timestamp: TS }, NOW), true);
});

// Decoding must not let a re-encoded URI hash to a signed string whose portalId differs
// from the one the handler parses: %26/%3D stay encoded, so the '&'/'=' sequence is
// identical on both sides and the tenant boundary holds.
test("does not decode separators (%26 / %3D) — a value cannot forge a query parameter", () => {
  const wire = "https://api.example.com/api/settings?portalId=42%26portalId%3D99";
  const forged = "https://api.example.com/api/settings?portalId=42&portalId=99";
  const sig = sign("GET", forged, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: wire, rawBody: "", signature: sig, timestamp: TS }, NOW), false);
});

test("encoding the '?' verifies but yields no query — the handler must 400, never read a portal", () => {
  const signed = "https://api.example.com/api/settings?portalId=42";
  const wire = "https://api.example.com/api/settings%3FportalId=42";
  const sig = sign("GET", signed, "", TS);
  // the signature legitimately passes — decoding restores the '?' HubSpot signed...
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: wire, rawBody: "", signature: sig, timestamp: TS }, NOW), true);
  // ...but no portalId parses out of the wire URL, so the handler cannot act on a tenant.
  assert.equal(new URL(wire).searchParams.get("portalId"), null);
});

test("double-encoding fails closed (%25 is never decoded)", () => {
  const signed = "https://api.example.com/api/settings?e=a%40b.com"; // HubSpot's single decode
  const wire = "https://api.example.com/api/settings?e=a%2540b.com";
  const sig = sign("GET", signed, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: wire, rawBody: "", signature: sig, timestamp: TS }, NOW), false);
});
test("query-string percent-encodings are left as-is (not decoded)", () => {
  const uri = "https://api.example.com/api/settings?q=%3D&portalId=42"; // %3D stays in query
  const sig = sign("GET", uri, "", TS); // signed verbatim, query not decoded
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri, rawBody: "", signature: sig, timestamp: TS }, NOW), true);
});
test("tampered body fails", () => {
  const sig = sign("POST", URI, `{"feedUrl":"x"}`, TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "POST", uri: URI, rawBody: `{"feedUrl":"y"}`, signature: sig, timestamp: TS }, NOW), false);
});
test("far-future timestamp fails", () => {
  const sig = sign("GET", URI, "", TS);
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: URI, rawBody: "", signature: sig, timestamp: TS }, NOW - 300_001), false);
});
test("non-numeric timestamp fails", () => {
  const sig = sign("GET", URI, "", "not-a-number");
  assert.equal(verifyHubSpotSignature(SECRET, { method: "GET", uri: URI, rawBody: "", signature: sig, timestamp: "not-a-number" }, NOW), false);
});
