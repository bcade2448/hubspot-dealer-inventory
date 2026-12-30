import type { Vehicle } from "../vehicle.js";

/**
 * Dealer feeds never use our column names. Rather than one adapter per DMS, headers are
 * matched against known aliases after folding case and punctuation, so `Vin`, `vin` and
 * `VIN` — or `mileage.value` and `Mileage Value` — all land on the same canonical field.
 */
export function foldHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type CanonicalField =
  | "vin" | "stockNumber" | "year" | "make" | "model" | "condition" | "bodyType"
  | "price" | "miles" | "fuelType" | "extColor" | "locationId" | "category" | "description"
  | "trim" | "msrp" | "rebatePrice";

/** Aliases are stored folded. First match in header order wins. */
const ALIASES: Record<CanonicalField, string[]> = {
  vin: ["vin", "vinnumber", "serialnumber"],
  stockNumber: ["stocknumber", "stock", "stockno", "stockid", "unitnumber", "unit"],
  year: ["year", "modelyear", "yr"],
  make: ["make", "manufacturer", "brand"],
  model: ["model", "modelnumber", "modelname"],
  condition: ["condition", "stateofvehicle", "newused", "usednew", "type", "conditiontype"],
  bodyType: ["bodytype", "bodystyle", "xbodystyle", "body", "bodysubtype", "cabstyle"],
  price: ["price", "sellingprice", "askingprice", "priceusd", "ourprice", "webprice"],
  miles: ["miles", "mileage", "mileagevalue", "odometer", "kilometers", "km"],
  fuelType: ["fueltype", "xfueltype", "fuel"],
  extColor: ["extcolor", "exteriorcolor", "exteriorcolour", "extcolour", "color", "colour"],
  locationId: ["locationid", "unitlocation", "dealershipname", "dealername", "dealerid", "branch", "xadvbranch", "location", "locationname", "storename"],
  category: ["category", "vehicletype", "class", "xclass"],
  trim: ["trim", "trimlevel", "trimname"],
  msrp: ["msrp", "listprice", "retailprice", "msrpdecs", "msrp2", "stickerprice"],
  rebatePrice: ["rebateprice", "rebate", "rebatedprice", "saleprice", "specialprice", "discountprice"],
  description: ["description", "comments", "webcomments", "xwebcomments", "detaileddescription"],
};

/**
 * Columns whose NAME marks them as image sources. Covers the indexed form (image[0].url →
 * image0url) and the prefixed forms real feeds use (primary_image_url, all_image_urls).
 */
const PHOTO_NAME = /^(?:primary|main|hero|all|additional|extra|other)?(?:photo|image|picture)s?\d*(?:url)?s?$/;

export interface Mapping {
  /** canonical field -> the original (unfolded) header it came from */
  fields: Partial<Record<CanonicalField, string>>;
  photoColumns: string[];
  missing: CanonicalField[];
  /** fields resolved by a value-based guess rather than a known name — surfaced to the dealer */
  guessed: string[];
}

/** Fields without which a listing is not worth publishing. */
export const REQUIRED: CanonicalField[] = ["vin", "year", "make", "model"];
/** Fields a buyer expects to see or filter on; their absence is reported but not fatal. */
export const IMPORTANT: CanonicalField[] = ["price", "miles", "condition", "bodyType", "extColor"];

export function detectMapping(headers: string[], sample: Record<string, string>[] = []): Mapping {
  const folded = headers.map((h) => [foldHeader(h), h] as const);
  const taken = new Set<string>();
  const fields: Partial<Record<CanonicalField, string>> = {};

  // Match the whole folded name and its last dotted segment, so both the CSV shape
  // (`image[0].url` → image0url) and the XML shape (`images.image`) are recognised.
  const isPhotoName = (h: string) =>
    PHOTO_NAME.test(foldHeader(h)) || PHOTO_NAME.test(foldHeader(h.split(".").pop() ?? ""));
  const photoColumns = folded.filter(([, h]) => isPhotoName(h)).map(([, h]) => h);
  photoColumns.forEach((h) => taken.add(h));

  for (const [field, aliases] of Object.entries(ALIASES) as [CanonicalField, string[]][]) {
    for (const alias of aliases) {
      const hit = folded.find(([f, h]) => f === alias && !taken.has(h));
      if (hit) { fields[field] = hit[1]; taken.add(hit[1]); break; }
    }
  }

  const guessed: string[] = [];
  // `status` means new/used in one real feed and available/sold in another, so it is adopted
  // as the condition only when its values actually say new/used — never by name alone.
  if (!fields.condition) {
    const candidate = folded.find(([f, h]) => f === "status" && !taken.has(h));
    if (candidate && looksLikeConditionColumn(sample.map((r) => r[candidate[1]] ?? ""))) {
      fields.condition = candidate[1];
      taken.add(candidate[1]);
      guessed.push(`new/used (from the "${candidate[1]}" column)`);
    }
  }
  // `url` means the listing page in one real feed and the image in another, so it is never
  // trusted by name. Only adopt it as a photo source when nothing else supplied photos AND
  // its values actually look like images — and say so, rather than guessing silently.
  if (photoColumns.length === 0) {
    const candidate = folded.find(([f]) => f === "url" || f === "imagelink" || f === "photolink");
    if (candidate && looksLikeImageColumn(sample.map((r) => r[candidate[1]] ?? ""))) {
      photoColumns.push(candidate[1]);
      guessed.push(`photos (from the "${candidate[1]}" column)`);
    }
  }

  const missing = [...REQUIRED, ...IMPORTANT].filter((f) => !fields[f]);
  if (photoColumns.length === 0) missing.push("photos" as CanonicalField);
  return { fields, photoColumns, missing, guessed };
}

function looksLikeConditionColumn(values: string[]): boolean {
  const seen = values.filter(Boolean).slice(0, 20);
  if (!seen.length) return false;
  const conditionish = seen.filter((v) => ["new", "used", "preowned", "certified"].includes(foldHeader(v)));
  return conditionish.length >= seen.length * 0.8;
}

function looksLikeImageColumn(values: string[]): boolean {
  const seen = values.filter(Boolean).slice(0, 20);
  if (!seen.length) return false;
  const imageish = seen.filter((v) => {
    if (!/^https?:\/\//i.test(v)) return false;
    if (/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(v)) return true;
    try { return /(^|\.)(images?|photos?|cdn|media)\./i.test(new URL(v).hostname); } catch { return false; }
  });
  return imageish.length >= seen.length * 0.8;
}

/** A truck priced above this is treated as unparseable rather than published wrong. */
const MAX_PLAUSIBLE_PRICE = 5_000_000;

export function parseMoney(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  // Real feeds carry "237345 USD", "$237,345", and "7600,229900 USD" — the last is corrupt.
  // Strip currency and separators, then reject implausible magnitudes instead of publishing them.
  const m = /-?\d[\d.,\s]*/.exec(raw);
  if (!m) return undefined;
  const n = Number(m[0].replace(/[,\s]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > MAX_PLAUSIBLE_PRICE) return undefined;
  return n;
}

export function parseCount(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const n = Number(String(raw).replace(/[,\s]/g, "").replace(/[^\d.-].*$/, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** "New"/"new"/"N" -> new; "Used"/"Pre-Owned" -> used; anything else passes through as-is. */
export function normalizeCondition(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const f = foldHeader(raw);
  if (f === "new" || f === "n") return "new";
  if (f === "used" || f === "u" || f === "preowned" || f === "usedpreowned") return "used";
  return raw;
}

/**
 * Spec keys get the same alias treatment as columns. Both the search widget and the
 * server-rendered detail page read fixed names (engine_make, horsepower, transmission_model
 * …); without this a TruckPaper feed's `xEngineHP` would sit in the spec bag as
 * `spec_xEngineHP` and every Engine/Horsepower field on the site would render blank.
 */
const SPEC_ALIASES: Record<string, string[]> = {
  engine_make: ["xenginemake", "enginemake", "enginemanufacturer"],
  engine: ["xenginemodel", "enginemodel", "engine"],
  horsepower: ["xenginehp", "enginehp", "horsepower", "hp"],
  torque: ["xenginetorque", "enginetorque", "torque"],
  transmission: ["transmission", "xtranstype", "transmissiontype"],
  transmission_model: ["xtransmodel", "transmissionmodel"],
  transmission_speed: ["xtransspeed", "transmissionspeed", "speeds"],
  drivetrain: ["drivetrain", "drive"],
  axles: ["xaxles", "axles"],
  wheelbase: ["xwheelbase", "wheelbase"],
  rear_axle_make: ["xrarmake", "rearaxlemake"],
  rear_axle_ratio: ["xraratio", "rearaxleratio", "ratio"],
  suspension: ["xsuspension", "suspension"],
  gvwr: ["xgvwr", "gvwr"],
  sleeper: ["xsleepertype", "sleepersize", "sleeper"],
  cab: ["cabstyle", "xcabconfiguration", "cab"],
  brakes: ["xbrakes", "brakes"],
  tire_size: ["xtiresize", "tiresize"],
  transmission_make: ["xtransmake", "transmissionmake"],
};

const SPEC_BY_ALIAS = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(SPEC_ALIASES)) {
  for (const a of aliases) SPEC_BY_ALIAS.set(a, canonical);
}

const DANGEROUS = new Set(["__proto__", "constructor", "prototype"]);

export function mapRow(row: Record<string, string>, m: Mapping): Vehicle {
  const get = (f: CanonicalField) => {
    const col = m.fields[f];
    return col ? (row[col] ?? "").trim() : "";
  };

  const photos: string[] = [];
  for (const col of m.photoColumns) {
    const raw = (row[col] ?? "").trim();
    if (!raw) continue;
    // A cell may hold one photo or several delimited ones; indexed columns hold one each.
    // Values are kept as-is rather than filtered to http(s) — feeds legitimately use
    // protocol-relative and site-relative paths, and dropping those loses every photo.
    // Commas are not separators here: they appear inside real image URLs.
    for (const p of raw.split(/[|;\s]+/)) if (p) photos.push(p);
  }

  const used = new Set<string>([...Object.values(m.fields), ...m.photoColumns]);
  const specs: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (used.has(k) || DANGEROUS.has(k) || v === "" || v == null) continue;
    // A recognised spec takes its canonical name; anything else keeps the feed's own key.
    const key = SPEC_BY_ALIAS.get(foldHeader(k.split(".").pop() ?? k)) ?? k;
    if (!DANGEROUS.has(key)) specs[key] = String(v).trim();
  }

  return {
    vin: get("vin"),
    stockNumber: get("stockNumber") || undefined,
    // Number("") is 0, not NaN — without this guard a feed with no year column would
    // import every row as year 0 and sail past the "0 usable vehicles" safety net.
    year: get("year") ? Number(get("year")) : NaN,
    make: get("make"),
    model: get("model"),
    condition: normalizeCondition(get("condition")),
    bodyType: get("bodyType") || undefined,
    price: parseMoney(get("price")),
    trim: get("trim") || undefined,
    msrp: parseMoney(get("msrp")),
    rebatePrice: parseMoney(get("rebatePrice")),
    miles: parseCount(get("miles")),
    fuelType: get("fuelType") || undefined,
    extColor: get("extColor") || undefined,
    photos: [...new Set(photos)],
    status: "available",
    locationId: get("locationId") || undefined,
    category: get("category") || "truck",
    specs,
    description: get("description") || undefined,
  };
}
