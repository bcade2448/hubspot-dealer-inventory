import { test } from "node:test";
import assert from "node:assert/strict";
import { validateFeed } from "./feed-validate.js";

const okCsv = "vin,year,make,model\nA1,2020,Freightliner,Cascadia\n";
const okJson = JSON.stringify([{ vin: "B2", year: 2019, make: "Kenworth", model: "T680" }]);

test("valid csv → ok with count", async () => {
  const r = await validateFeed("https://d.example.com/f.csv", "csv", { fetchText: async () => okCsv });
  assert.equal(r.ok, true);
  assert.equal(r.vehicleCount, 1);
  assert.deepEqual(r.coverage!.unmatched.sort(), ["body type", "exterior color", "mileage", "new/used", "photos", "price"]);
});
test("valid json → ok with count", async () => {
  const r = await validateFeed("https://d.example.com/f.json", "json", { fetchText: async () => okJson });
  assert.equal(r.ok, true);
  assert.equal(r.vehicleCount, 1);
});
test("unreachable feed → error", async () => {
  const r = await validateFeed("https://d.example.com/f.csv", "csv", { fetchText: async () => { throw new Error("Feed fetch failed: 404"); } });
  assert.equal(r.ok, false);
  assert.match(r.error!, /404|fetch/i);
});
test("malformed json → parse error", async () => {
  const r = await validateFeed("https://d.example.com/f.json", "json", { fetchText: async () => "{ not valid json" });
  assert.equal(r.ok, false);
  assert.match(r.error!, /parse|read/i);
});
test("zero usable vehicles → error", async () => {
  const r = await validateFeed("https://d.example.com/f.csv", "csv", { fetchText: async () => "vin,year\nA1,notayear\n" });
  assert.equal(r.ok, false);
});
test("unknown format returns without fetching", async () => {
  let called = false;
  const r = await validateFeed("https://d.example.com/f", "xlsx", { fetchText: async () => { called = true; return "x"; } });
  assert.equal(r.ok, false);
  assert.match(r.error!, /format/i);
  assert.equal(called, false);
});

test("a dead hostname names the host and says what to do, not 'fetch failed'", async () => {
  const dns = Object.assign(new Error("fetch failed"), { cause: { code: "ENOTFOUND" } });
  const r = await validateFeed("https://feed.example.com/f.csv", "csv", { fetchText: async () => { throw dns; } });
  assert.equal(r.ok, false);
  assert.match(r.error!, /feed\.example\.com/, "names the host that failed");
  assert.match(r.error!, /typo|doesn't exist/i, "tells the dealer what to check");
  assert.doesNotMatch(r.error!, /^Couldn't read that feed: fetch failed/, "the bare undici message is never shown");
});

test("a feed behind a login points at the credential fields", async () => {
  const r = await validateFeed("https://feed.example.com/f.csv", "csv", {
    fetchText: async () => { throw new Error("Feed fetch failed: 403"); },
  });
  assert.match(r.error!, /403/);
  assert.match(r.error!, /username and password/i, "credentials are now supported, so say how to supply them");
});

test("a 404 points at the path rather than the host", async () => {
  const r = await validateFeed("https://feed.example.com/nope.csv", "csv", {
    fetchText: async () => { throw new Error("Feed fetch failed: 404"); },
  });
  assert.match(r.error!, /404/);
  assert.match(r.error!, /path/i);
});

test("an HTML page says so instead of blaming the columns", async () => {
  const r = await validateFeed("https://feed.example.com/f.csv", "csv", {
    fetchText: async () => "<!DOCTYPE html><html><body>Inventory</body></html>",
  });
  assert.match(r.error!, /web page, not a CSV/i);
});

test("a real CSV with wrong columns quotes the header it actually saw", async () => {
  const r = await validateFeed("https://feed.example.com/f.csv", "csv", {
    fetchText: async () => "sku,manufacturer,modelname\n1,Volvo,VNL",
  });
  assert.match(r.error!, /Year/i, "names the field that was missing");
  assert.match(r.error!, /sku,manufacturer,modelname/, "shows the header so the dealer can compare");
});

test("the safeFetch URL guards pass through unchanged (already dealer-readable)", async () => {
  const r = await validateFeed("http://feed.example.com/f.csv", "csv", {
    fetchText: async () => { throw new Error("Feed URL must use https"); },
  });
  assert.equal(r.error, "Feed URL must use https");
});

test("an XML feed validates and reports coverage", async () => {
  const xml = `<inventory><vehicle><Vin>A1</Vin><Year>2021</Year><Make>Volvo</Make><Model>VNL</Model><SellingPrice>150000</SellingPrice></vehicle><vehicle><Vin>B2</Vin><Year>2022</Year><Make>Peterbilt</Make><Model>579</Model><SellingPrice>180000</SellingPrice></vehicle></inventory>`;
  const r = await validateFeed("https://d.example.com/f.xml", "xml", { fetchText: async () => xml });
  assert.equal(r.ok, true);
  assert.equal(r.vehicleCount, 2);
  assert.equal(r.coverage!.withPrice, 2);
  assert.ok(r.coverage!.unmatched.includes("photos"), "a feed with no images says so rather than reporting plain success");
});
