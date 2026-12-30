import { test } from "node:test";
import assert from "node:assert/strict";
import { pushTheme, createInventoryPage, publishPage } from "./cms-provision.js";

const SEARCH = { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" };

function rec() {
  const calls: any[] = [];
  const http = (async (url: any, init: any) => {
    let body: any = undefined;
    if (init?.body) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        body = String(init.body);
      }
    }
    calls.push({ url: String(url), method: init?.method, body, auth: init?.headers?.Authorization, raw: init?.body });
    if (String(url).includes("/pages/site-pages") && init?.method === "POST") return new Response(JSON.stringify({ id: "page-1" }), { status: 201 });
    if (init?.method === "PATCH") return new Response(JSON.stringify({ id: "page-1", url: "https://p.hs-sites.com/inventory", state: "PUBLISHED" }), { status: 200 });
    return new Response("{}", { status: 200 });
  }) as any;
  return { calls, http };
}

test("pushTheme PUTs the rendered template as a multipart file to the source-code path", async () => {
  const { calls, http } = rec();
  await pushTheme("tok", "https://cdn.example.com/widget", SEARCH, http);
  const put = calls.find((c) => c.method === "PUT" && c.url.includes("/templates/"));
  assert.ok(put.url.includes("/cms/v3/source-code/published/content/dealer-inventory-theme/templates/inventory-dynamic.html"));
  assert.equal(put.auth, "Bearer tok");
  assert.ok(put.raw instanceof FormData, "PUT body is multipart/form-data (not a raw string → avoids 415)");
  const file = (put.raw as FormData).get("file");
  const text = await (file as Blob).text();
  assert.ok(text.includes("https://cdn.example.com/widget/inventory-search.js"), "uploaded file contains the rendered asset base, not the placeholder");
  assert.ok(!text.includes("__ASSET_BASE__"), "no unsubstituted placeholder in the uploaded template");
  assert.ok(text.includes("inventory_12345678"), "the dealer's own index is baked into the page");
  assert.ok(!/__ALGOLIA_[A-Z_]+__/.test(text), "no unsubstituted Algolia placeholder ships to the portal");
});

test("pushTheme ships the theme settings schema, or the palette/title hooks resolve to nothing", async () => {
  const { calls, http } = rec();
  await pushTheme("tok", "https://cdn.example.com/widget", SEARCH, http);
  const paths = calls.filter((c) => c.method === "PUT").map((c) => c.url.split("/content/")[1]);
  assert.deepEqual(paths, [
    "dealer-inventory-theme/theme.json",
    "dealer-inventory-theme/fields.json",
    "dealer-inventory-theme/templates/inventory-dynamic.html",
  ]);
  const fields = await ((calls[1].raw as FormData).get("file") as Blob).text();
  for (const name of ["page_title", "palette", "brand", "ink"]) {
    assert.ok(fields.includes(`"${name}"`), `fields.json defines ${name}`);
  }
});

test("pushTheme refuses a search config that could break out of the injected JS string", async () => {
  const { http, calls } = rec();
  await assert.rejects(
    () => pushTheme("tok", "https://cdn.example.com/w", { ...SEARCH, indexName: 'x";evil()//' }, http),
    /invalid Algolia/,
  );
  assert.equal(calls.length, 0, "nothing is uploaded when the config is rejected");
});

test("pushTheme refuses an empty index name rather than publishing a page bound to nothing", async () => {
  const { http } = rec();
  await assert.rejects(() => pushTheme("tok", "https://cdn.example.com/w", { ...SEARCH, indexName: "" }, http), /invalid Algolia/);
});

test("pushTheme throws on a missing/invalid asset base (fail fast, no PUT)", async () => {
  let called = false;
  const http = (async () => { called = true; return new Response("{}", { status: 200 }); }) as any;
  await assert.rejects(() => pushTheme("tok", "", SEARCH, http), /ASSET_BASE_URL/);
  await assert.rejects(() => pushTheme("tok", undefined as any, SEARCH, http), /ASSET_BASE_URL/);
  await assert.rejects(() => pushTheme("tok", "http://insecure.example.com/widget", SEARCH, http), /ASSET_BASE_URL/);
  assert.equal(called, false, "no PUT attempted when assetBase is invalid");
});

test("createInventoryPage POSTs a DRAFT page bound to the table and returns the id", async () => {
  const { calls, http } = rec();
  const id = await createInventoryPage("tok", "42", http);
  assert.equal(id, "page-1");
  const post = calls.find((c) => c.method === "POST");
  assert.equal(post.body.state, "DRAFT");
  assert.equal(post.body.dynamicPageHubDbTableId, "42");
  assert.equal(post.body.slug, "inventory");
});

test("publishPage PATCHes state PUBLISHED and returns the url", async () => {
  const { calls, http } = rec();
  const url = await publishPage("tok", "page-1", "2026-07-24T00:00:00.000Z", http);
  assert.equal(url, "https://p.hs-sites.com/inventory");
  const patch = calls.find((c) => c.method === "PATCH");
  assert.equal(patch.body.state, "PUBLISHED");
  assert.ok(patch.url.includes("/cms/v3/pages/site-pages/page-1"), "PATCH targets the page by id");
});
