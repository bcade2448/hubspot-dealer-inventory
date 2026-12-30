import { test } from "node:test";
import assert from "node:assert/strict";
import { renderTemplate } from "./page-template.js";

test("renderTemplate substitutes every __ASSET_BASE__ and leaves HubL intact", () => {
  const out = renderTemplate("https://cdn.example.com/widget", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  assert.ok(!out.includes("__ASSET_BASE__"), "no placeholder remains");
  assert.ok(out.includes("https://cdn.example.com/widget/inventory-search.js"));
  assert.ok(out.includes("https://cdn.example.com/widget/inventory-search.css"));
  assert.ok(out.includes("{{ row.year }} {{ row.make }} {{ row.model }}"), "HubL preserved");
  assert.ok(out.includes("dynamic_page_hubdb_row"), "dynamic branch preserved");
});

test("the rendered page carries no hardcoded dealer brand", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  // A demo brand here would appear in the <title> of every dealer who installs.
  assert.ok(html.includes("site_settings.company_name"), "title falls back to the portal's own company name");
});

test("both views receive the search + lead-form config", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  const head = html.slice(0, html.indexOf("</head>"));
  assert.ok(head.includes("window.__INVENTORY__"), "config sits in <head>, so the detail view can post to the form too");
  assert.equal(html.split("window.__INVENTORY__ = ").length - 1, 1, "declared once, not per branch");
});

test("the detail view posts inquiries to HubSpot rather than linking away", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  assert.ok(html.includes("api.hsforms.com/submissions/v3/integration/submit"), "the SEO landing page captures the lead itself");
  assert.ok(!html.includes("/contact?vehicle="), "the placeholder contact link is gone");
});

test("the detail view emits Vehicle, Offer and BreadcrumbList structured data", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  assert.equal(html.split('type="application/ld+json"').length - 1, 3, "Vehicle, BreadcrumbList and the listing's ItemList");
  assert.ok(html.includes('"@type": "Vehicle"'));
  assert.ok(html.includes('"@type": "Offer"'));
  assert.ok(html.includes('"@type": "BreadcrumbList"'));
  assert.ok(html.includes('"@type": "ItemList"'), "the client-rendered listing is otherwise invisible to a crawler");
});

test("every value interpolated into JSON-LD is escaped", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  const blocks = html.split('type="application/ld+json"').slice(1);
  for (const b of blocks) {
    const body = b.slice(0, b.indexOf("</script>"));
    // A quote in a dealer's description would otherwise produce invalid JSON-LD, which is
    // worse than emitting none: search engines discard the whole block.
    for (const m of body.matchAll(/"\{\{ ([^}]*?) \}\}"/g)) {
      assert.match(m[1], /escapejson/, `unescaped value in JSON-LD: {{ ${m[1]} }}`);
    }
  }
});

test("price is omitted from the offer rather than published as zero", () => {
  const html = renderTemplate("https://cdn.example.com/w", { appId: "APPID123", searchKey: "searchkey123", indexName: "inventory_12345678", portalId: "12345678", leadFormId: "form-guid-1" });
  assert.ok(html.includes("{% if row.price and row.price > 0 %},\"offers\""),
    "a zero-price offer would be indexed as a free truck");
});
