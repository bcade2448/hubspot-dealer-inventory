import { test } from "node:test";
import assert from "node:assert/strict";
import { uploadImage, safeName, FOLDER } from "./hubspot-files.js";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function rec(status = 201, body: any = { url: "https://cdn.example.com/hubfs/a.png" }) {
  const calls: any[] = [];
  const http = (async (url: any, init: any) => {
    calls.push({ url: String(url), method: init?.method, auth: init?.headers?.Authorization, form: init?.body });
    return new Response(JSON.stringify(body), { status });
  }) as any;
  return { calls, http };
}

test("an image is uploaded to the dealer's own file library and made publicly viewable", async () => {
  const { calls, http } = rec();
  const url = await uploadImage("tok", { name: "front.png", type: "image/png", bytes: png }, http);
  assert.equal(url, "https://cdn.example.com/hubfs/a.png");
  assert.equal(calls[0].auth, "Bearer tok", "uses the dealer's token, so the file is theirs");
  const form = calls[0].form as FormData;
  assert.equal(form.get("folderPath"), FOLDER);
  const options = JSON.parse(String(form.get("options")));
  assert.equal(options.access, "PUBLIC_INDEXABLE", "a private file would 404 on the public vehicle page");
});

test("only real image types are accepted, and nothing is sent for the rest", async () => {
  const { calls, http } = rec();
  for (const type of ["application/pdf", "text/html", "image/svg+xml", ""]) {
    await assert.rejects(() => uploadImage("tok", { name: "x", type, bytes: png }, http), /Unsupported image type/);
  }
  assert.equal(calls.length, 0, "a rejected type never reaches HubSpot");
});

test("empty and oversized files are refused with a message a dealer can act on", async () => {
  const { http } = rec();
  await assert.rejects(() => uploadImage("tok", { name: "x.png", type: "image/png", bytes: new Uint8Array(0) }, http), /empty/);
  await assert.rejects(
    () => uploadImage("tok", { name: "x.png", type: "image/png", bytes: new Uint8Array(9 * 1024 * 1024) }, http),
    /under 8 MB/);
});

test("filenames are stripped of paths and unsafe characters", () => {
  assert.equal(safeName("../../etc/passwd"), "passwd");
  assert.equal(safeName("C:\\photos\\front truck.jpg"), "front-truck.jpg");
  assert.equal(safeName(""), "photo.jpg");
  assert.equal(safeName("..."), "photo.jpg");
  assert.equal(safeName("a".repeat(200)).length, 100);
});

test("a failed upload surfaces the status rather than returning an unusable url", async () => {
  const { http } = rec(403, { message: "no" });
  await assert.rejects(() => uploadImage("tok", { name: "a.png", type: "image/png", bytes: png }, http), /File upload failed: 403/);
  const { http: noUrl } = rec(201, {});
  await assert.rejects(() => uploadImage("tok", { name: "a.png", type: "image/png", bytes: png }, noUrl), /no URL/);
});
