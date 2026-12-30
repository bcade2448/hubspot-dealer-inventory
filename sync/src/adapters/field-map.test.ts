import { test } from "node:test";
import assert from "node:assert/strict";
import { csvAdapter, parseCsvFeed } from "./csv.js";
import { parseJsonFeed } from "./json.js";
import { parseMoney, normalizeCondition, detectMapping } from "./field-map.js";

// Header shapes from two common dealer feed formats, with made-up vehicle data.
const META = [
  "vin,stock_number,year,make,model,fuel_type,description,image[0].url,image[1].url,mileage.value,price,state_of_vehicle,exterior_color,body_style,dealer_name",
  'SAMPLE00000000001,S1001,2026,International,HX,DIESEL,A dump truck,https://images.app.example.com/a,https://images.app.example.com/b,1,237345 USD,new,Grey,TRUCK,Example Trucks',
].join("\n");

const TRUCKPAPER = [
  "Dealershipname,Vin,stock,new-used,Year,Make,modelnumber,body,miles,extcolor,sellingprice,Description,xBodyStyle,xFuelType,url",
  "Example Trucks,SAMPLE00000000001,S1001,New,2026,INTERNATIONAL,HX,OTHER,0,Grey,237345,A dump truck,DUMP,Diesel,https://images.app.example.com/a",
].join("\n");

test("a Meta catalog feed maps onto canonical fields", () => {
  const [v] = csvAdapter(META);
  assert.equal(v.vin, "SAMPLE00000000001");
  assert.equal(v.price, 237345, "the ' USD' suffix must not defeat the number parse");
  assert.equal(v.miles, 1, "mileage.value");
  assert.equal(v.condition, "new", "state_of_vehicle");
  assert.equal(v.extColor, "Grey");
  assert.deepEqual(v.photos, ["https://images.app.example.com/a", "https://images.app.example.com/b"],
    "indexed image[N].url columns are collected into photos");
});

test("a TruckPaper export maps onto the same canonical fields", () => {
  const [v] = csvAdapter(TRUCKPAPER);
  assert.equal(v.vin, "SAMPLE00000000001", "capitalised `Vin` folds to vin");
  assert.equal(v.price, 237345, "sellingprice");
  assert.equal(v.condition, "new", "`new-used` folds to newused → condition");
  assert.equal(v.model, "HX", "modelnumber");
  assert.equal(v.fuelType, "Diesel", "xFuelType");
  assert.equal(v.bodyType, "DUMP", "xBodyStyle wins over the vaguer `body`");
});

test("the same truck from both feeds produces the same core listing", () => {
  const [a] = csvAdapter(META);
  const [b] = csvAdapter(TRUCKPAPER);
  for (const f of ["vin", "year", "price", "condition", "extColor"] as const) {
    assert.deepEqual(a[f], b[f], `${f} must agree across feed formats`);
  }
});

test("`url` is adopted as a photo column only when its values look like images", () => {
  const withImages = parseCsvFeed(TRUCKPAPER);
  assert.deepEqual(withImages.mapping.photoColumns, ["url"]);
  assert.match(withImages.mapping.guessed[0] ?? "", /photos/, "the guess is disclosed, not silent");

  // Same column name, but holding listing pages — the Meta feed's meaning of `url`.
  const listing = parseCsvFeed("vin,year,make,model,url\nA1,2020,Volvo,VNL,https://dealer.example.com/inventory/a1");
  assert.deepEqual(listing.mapping.photoColumns, [], "listing links must never be imported as photos");
});

test("coverage names the fields a feed does not supply", () => {
  const { mapping } = parseCsvFeed("vin,year,make,model\nA1,2020,Volvo,VNL");
  assert.deepEqual([...mapping.missing].sort(), ["bodyType", "condition", "extColor", "miles", "photos", "price"]);
});

test("parseMoney handles real-world price formatting and rejects corrupt values", () => {
  assert.equal(parseMoney("237345 USD"), 237345);
  assert.equal(parseMoney("$237,345.00"), 237345);
  assert.equal(parseMoney("7600,229900 USD"), undefined, "a corrupt double value is dropped, not published");
  assert.equal(parseMoney("Call for price"), undefined);
  assert.equal(parseMoney("0"), undefined, "a zero price is not a real price");
  assert.equal(parseMoney(""), undefined);
});

test("condition normalises the many spellings dealers use", () => {
  for (const raw of ["New", "new", "N"]) assert.equal(normalizeCondition(raw), "new");
  for (const raw of ["Used", "PRE-OWNED", "u"]) assert.equal(normalizeCondition(raw), "used");
  assert.equal(normalizeCondition("Certified"), "Certified", "unknown values pass through rather than being lost");
});

test("a feed with no year column yields no usable vehicles instead of importing year 0", () => {
  // Number("") is 0, which would sail past the mass-unpublish guard.
  const vs = csvAdapter("vin,make,model\nA1,Volvo,VNL").filter((v) => Number.isFinite(v.year));
  assert.equal(vs.length, 0);
});

test("one alias never claims two columns", () => {
  const m = detectMapping(["price", "sellingprice", "vin", "year", "make", "model"]);
  assert.equal(m.fields.price, "price", "the first alias in preference order wins");
  const claimed = Object.values(m.fields);
  assert.equal(new Set(claimed).size, claimed.length, "no column is claimed by two fields");
});

test("a JSON feed goes through the same aliases as CSV", () => {
  const raw = JSON.stringify([{ Vin: "A1", Year: 2021, Make: "Volvo", modelnumber: "VNL",
    sellingprice: "150000 USD", photos: ["https://img.example.com/1.jpg"], "new-used": "Used" }]);
  const { vehicles } = parseJsonFeed(raw);
  assert.equal(vehicles[0].vin, "A1");
  assert.equal(vehicles[0].price, 150000);
  assert.equal(vehicles[0].condition, "used");
  assert.deepEqual(vehicles[0].photos, ["https://img.example.com/1.jpg"]);
});

test("engine and drivetrain specs get canonical names so the page can render them", () => {
  // TruckPaper's x-prefixed spec columns — the widget and detail page read fixed names.
  const csv = [
    "Vin,Year,Make,modelnumber,xEngineMake,xEngineModel,xEngineHP,xTransModel,xRARatio,xGVWR",
    "A1,2026,INTERNATIONAL,HX,CUMMINS,X15,565,ENDURANT XD 18 SPD,4.89,80000",
  ].join("\n");
  const [v] = csvAdapter(csv);
  assert.equal(v.specs.engine_make, "CUMMINS");
  assert.equal(v.specs.engine, "X15");
  assert.equal(v.specs.horsepower, "565");
  assert.equal(v.specs.transmission_model, "ENDURANT XD 18 SPD");
  assert.equal(v.specs.rear_axle_ratio, "4.89");
  assert.equal(v.specs.gvwr, "80000");
});

test("unrecognised spec columns keep the feed's own key rather than being dropped", () => {
  const [v] = csvAdapter("Vin,Year,Make,modelnumber,dealer_phone\nA1,2026,X,Y,(555) 010-0100");
  assert.equal(v.specs.dealer_phone, "(555) 010-0100");
});

test("prefixed image columns are recognised as photos", () => {
  // Shape from a third real feed: a primary image plus a pipe-delimited list of the rest.
  const csv = [
    "vin,year,make,model,primary_image_url,all_image_urls",
    "A1,2026,International,HX,https://img.example.com/1.jpg,https://img.example.com/1.jpg|https://img.example.com/2.jpg",
  ].join("\n");
  const { vehicles, mapping } = parseCsvFeed(csv);
  assert.deepEqual(mapping.photoColumns, ["primary_image_url", "all_image_urls"]);
  assert.deepEqual(vehicles[0].photos, ["https://img.example.com/1.jpg", "https://img.example.com/2.jpg"],
    "the duplicate primary is not listed twice");
  assert.ok(!mapping.missing.includes("photos" as any));
});

test("a `status` column of new/used becomes the condition, and is reported as a guess", () => {
  const { vehicles, mapping } = parseCsvFeed(
    "vin,year,make,model,status\nA1,2026,X,Y,new\nB2,2025,X,Y,used");
  assert.equal(vehicles[0].condition, "new");
  assert.equal(vehicles[1].condition, "used");
  assert.match(mapping.guessed.join(" "), /new\/used/, "the dealer is told we inferred it");
});

test("a `status` column of available/sold is NOT treated as the condition", () => {
  const { vehicles, mapping } = parseCsvFeed(
    "vin,year,make,model,status\nA1,2026,X,Y,available\nB2,2025,X,Y,sold");
  assert.equal(vehicles[0].condition, undefined, "availability is not a new/used value");
  assert.ok(mapping.missing.includes("condition" as any));
});

test("a zero or negative price is treated as no price, not as free", () => {
  // It must stay out of the index as a number, or it sorts cheapest and lands in the
  // lowest price-range filter while the page reads "Call for Price".
  for (const raw of ["0", "0.00", "$0", "-500", "0 USD"]) {
    assert.equal(parseMoney(raw), undefined, `${raw} is not a real price`);
  }
  const [v] = csvAdapter("vin,year,make,model,price\nA1,2026,X,Y,0");
  assert.equal(v.price, undefined);
});

test("MSRP is the sticker and price is what the truck sells for — they are separate fields", () => {
  // They were conflated: `msrp` used to be an alias for price, so a feed carrying both
  // published the sticker as the selling price.
  const csv = [
    "vin,year,make,model,msrp,sellingprice,rebate_price,trim",
    "A1,2026,International,HX,210000,189000,182500,Premium",
  ].join("\n");
  const [v] = csvAdapter(csv);
  assert.equal(v.price, 189000, "the selling price, not the sticker");
  assert.equal(v.msrp, 210000);
  assert.equal(v.rebatePrice, 182500);
  assert.equal(v.trim, "Premium");
});

test("a feed with only MSRP does not silently publish it as the selling price", () => {
  const [v] = csvAdapter("vin,year,make,model,msrp\nA1,2026,X,Y,210000");
  assert.equal(v.msrp, 210000);
  assert.equal(v.price, undefined, "no selling price was supplied, so the page says Call for Price");
});
