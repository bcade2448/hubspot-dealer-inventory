import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { encrypt, decrypt } from "./crypto.js";

const key = randomBytes(32).toString("base64");

test("encrypt/decrypt round-trips", () => {
  const blob = encrypt("pat-secret-token", key);
  assert.notEqual(blob, "pat-secret-token");
  assert.equal(decrypt(blob, key), "pat-secret-token");
});

test("tampered ciphertext throws", () => {
  const blob = encrypt("x", key);
  const bad = blob.slice(0, -2) + (blob.endsWith("aa") ? "bb" : "aa");
  assert.throws(() => decrypt(bad, key));
});

test("empty string round-trips", () => {
  assert.equal(decrypt(encrypt("", key), key), "");
});
