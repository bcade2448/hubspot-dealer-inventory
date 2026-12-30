import { slugify, type Vehicle } from "../../sync/src/vehicle.js";
import { toAlgoliaRecord } from "../../sync/src/algolia.js";
import { parseMoney, parseCount, normalizeCondition } from "../../sync/src/adapters/field-map.js";
import { FEED_SOURCE } from "../../sync/src/diff.js";

const BASE = "https://api.hubapi.com/cms/v3/hubdb";

export interface ManualVehicleInput {
  vin?: string; year?: string; make?: string; model?: string;
  stockNumber?: string; price?: string; miles?: string; condition?: string;
  trim?: string; msrp?: string; rebatePrice?: string;
  bodyType?: string; extColor?: string; fuelType?: string;
  photos?: string; description?: string;
}

export interface ManualVehicleDeps {
  getDealer(p: number): Promise<{ hubdbTableId: string | null; algoliaIndex: string | null } | null>;
  getToken(p: number): Promise<string>;
  saveObject(indexName: string, record: Record<string, any>): Promise<unknown>;
  http?: typeof fetch;
}

/** Thrown for anything the dealer can fix themselves; the handler turns it into a 422. */
export class InvalidVehicle extends Error {}

/**
 * Build a Vehicle from form input. Everything is typed by a person, so each field is
 * validated here rather than trusted — a bad VIN or year produces a broken public page and
 * a search record that cannot be found again.
 */
export function toVehicle(input: ManualVehicleInput): Vehicle {
  const vin = String(input.vin ?? "").trim().toUpperCase();
  if (!vin) throw new InvalidVehicle("VIN is required — it identifies the vehicle and forms its page address.");
  if (!/^[A-Z0-9]{6,25}$/.test(vin)) throw new InvalidVehicle("That VIN doesn't look right. Use letters and numbers only, with no spaces or dashes.");

  const year = Number(String(input.year ?? "").trim());
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new InvalidVehicle("Enter a four-digit year, for example 2026.");

  const make = String(input.make ?? "").trim();
  const model = String(input.model ?? "").trim();
  if (!make) throw new InvalidVehicle("Make is required.");
  if (!model) throw new InvalidVehicle("Model is required.");

  // One per line or comma-separated; only real URLs, since these go straight into <img src>.
  const photos = String(input.photos ?? "")
    .split(/[\n,|]+/).map((p) => p.trim()).filter(Boolean);
  const bad = photos.find((p) => !/^https:\/\//i.test(p));
  if (bad) throw new InvalidVehicle(`Photo links must start with https:// — check "${bad.slice(0, 40)}".`);

  return {
    vin, year, make, model,
    stockNumber: String(input.stockNumber ?? "").trim() || undefined,
    price: parseMoney(input.price),
    trim: String(input.trim ?? "").trim() || undefined,
    msrp: parseMoney(input.msrp),
    rebatePrice: parseMoney(input.rebatePrice),
    miles: parseCount(input.miles),
    condition: normalizeCondition(String(input.condition ?? "").trim()),
    bodyType: String(input.bodyType ?? "").trim() || undefined,
    extColor: String(input.extColor ?? "").trim() || undefined,
    fuelType: String(input.fuelType ?? "").trim() || undefined,
    photos,
    status: "available",
    category: "truck",
    specs: {},
    description: String(input.description ?? "").trim() || undefined,
  };
}

function toRow(v: Vehicle, columns: Set<string>): Record<string, any> {
  const all: Record<string, any> = {
    vin: v.vin, stock_number: v.stockNumber ?? "", year: v.year, make: v.make, model: v.model,
    condition: v.condition ?? "", body_type: v.bodyType ?? "", price: v.price ?? null,
    trim: v.trim ?? "", msrp: v.msrp ?? null, rebate_price: v.rebatePrice ?? null,
    miles: v.miles ?? null, fuel_type: v.fuelType ?? "", ext_color: v.extColor ?? "",
    photos: v.photos.join("|"), status: v.status, location_id: "", category: v.category,
    specs: JSON.stringify(v.specs), slug: slugify(v), description: v.description ?? "",
    // Deliberately NOT the feed marker: this row must be invisible to the sync's
    // overwrite and mark-sold passes.
    source: "manual",
  };
  // Never write a column the table does not have — HubDB rejects the whole row, and an
  // older table simply lacks the fields added since it was provisioned.
  return Object.fromEntries(Object.entries(all).filter(([k]) => columns.has(k)));
}

export async function addManualVehicle(
  deps: ManualVehicleDeps, portalId: number, input: ManualVehicleInput,
): Promise<{ vin: string; slug: string; protected: boolean }> {
  const vehicle = toVehicle(input);
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.hubdbTableId) throw new InvalidVehicle("Your inventory table isn't set up yet. Save your feed settings first.");

  const http = deps.http ?? fetch;
  const token = await deps.getToken(portalId);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const table = `${BASE}/tables/${dealer.hubdbTableId}`;

  const schema = await http(`${table}/draft`, { headers });
  if (!schema.ok) throw new Error(`HubDB read table failed: ${schema.status}`);
  const cols: any = await schema.json();
  const columns = new Set<string>(Array.isArray(cols.columns) ? cols.columns.map((c: any) => String(c.name)) : []);
  const hasSource = columns.has("source");

  // A second row with the same VIN would publish a duplicate page and silently overwrite
  // the first in Algolia, which keys on VIN.
  const dupe = await http(`${table}/rows?vin__eq=${encodeURIComponent(vehicle.vin)}`, { headers });
  if (dupe.ok) {
    const found: any = await dupe.json();
    if ((found.results ?? []).length > 0) {
      throw new InvalidVehicle(`A vehicle with VIN ${vehicle.vin} is already in your inventory.`);
    }
  }

  const create = await http(`${table}/rows/draft`, {
    method: "POST", headers,
    body: JSON.stringify({ path: slugify(vehicle), name: `${vehicle.year} ${vehicle.make} ${vehicle.model}`, values: toRow(vehicle, columns) }),
  });
  if (!create.ok) throw new Error(`HubDB row create failed: ${create.status} ${await create.text()}`);

  const pub = await http(`${table}/draft/publish`, { method: "POST", headers });
  if (!pub.ok) throw new Error(`HubDB publish failed: ${pub.status}`);

  // Index immediately rather than waiting for the next sync — the storefront reads Algolia,
  // so an unindexed vehicle is invisible however correct its HubDB row is.
  if (dealer.algoliaIndex) await deps.saveObject(dealer.algoliaIndex, toAlgoliaRecord(vehicle));

  return { vin: vehicle.vin, slug: slugify(vehicle), protected: hasSource };
}

export { FEED_SOURCE };
