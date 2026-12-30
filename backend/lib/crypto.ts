import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function keyBuf(keyB64?: string): Buffer {
  const k = keyB64 ?? process.env.TOKEN_ENC_KEY;
  if (!k) throw new Error("TOKEN_ENC_KEY not set");
  const buf = Buffer.from(k, "base64");
  if (buf.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes (base64)");
  return buf;
}

export function encrypt(plain: string, keyB64?: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyBuf(keyB64), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const tag = c.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString("base64")).join(":");
}

export function decrypt(blob: string, keyB64?: string): string {
  const parts = blob.split(":");
  if (parts.length !== 3 || !parts[0] || !parts[1]) throw new Error("bad ciphertext");
  const [ivB, tagB, ctB] = parts;
  const d = createDecipheriv("aes-256-gcm", keyBuf(keyB64), Buffer.from(ivB, "base64"));
  d.setAuthTag(Buffer.from(tagB, "base64"));
  return Buffer.concat([d.update(Buffer.from(ctB, "base64")), d.final()]).toString("utf8");
}
