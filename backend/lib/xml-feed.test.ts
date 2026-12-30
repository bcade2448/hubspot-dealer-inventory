import { test } from "node:test";
import assert from "node:assert/strict";
import { parseXmlFeed } from "./xml-feed.js";

test("an XML feed finds the repeated record element and maps it", () => {
  const xml = `<?xml version="1.0"?>
<inventory>
  <vehicle>
    <VIN>A1</VIN><Year>2021</Year><Make>Volvo</Make><Model>VNL</Model>
    <SellingPrice>150000</SellingPrice><new-used>Used</new-used>
    <images><image>https://img.example.com/1.jpg</image><image>https://img.example.com/2.jpg</image></images>
  </vehicle>
  <vehicle>
    <VIN>B2</VIN><Year>2022</Year><Make>Peterbilt</Make><Model>579</Model>
    <SellingPrice>180000</SellingPrice><new-used>New</new-used>
  </vehicle>
</inventory>`;
  const { vehicles } = parseXmlFeed(xml);
  assert.equal(vehicles.length, 2);
  assert.equal(vehicles[0].vin, "A1");
  assert.equal(vehicles[0].price, 150000);
  assert.equal(vehicles[0].condition, "used");
  assert.deepEqual(vehicles[0].photos, ["https://img.example.com/1.jpg", "https://img.example.com/2.jpg"],
    "repeated child elements collapse into the photos list");
  assert.equal(vehicles[1].make, "Peterbilt");
});

test("an XML feed with CDATA and attributes still maps", () => {
  const xml = `<listings><item id="9"><vin>C3</vin><year>2020</year><make>Kenworth</make>
    <model>T680</model><description><![CDATA[Sleeper <b>cab</b>]]></description></item></listings>`;
  const { vehicles } = parseXmlFeed(xml);
  assert.equal(vehicles[0].vin, "C3");
  assert.match(vehicles[0].description ?? "", /Sleeper/);
});

test("XML with no repeated records fails loudly rather than importing nothing", () => {
  assert.throws(() => parseXmlFeed("<inventory><note>no vehicles here</note></inventory>"), /no repeated vehicle elements/);
});
