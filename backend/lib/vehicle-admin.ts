import { slugify, type Vehicle } from "../../sync/src/vehicle.js";
import { toAlgoliaRecord } from "../../sync/src/algolia.js";
import { parseMoney, parseCount, normalizeCondition } from "../../sync/src/adapters/field-map.js";

const BASE = "https://api.hubapi.com/cms/v3/hubdb";

export interface AdminDeps {
  getDealer(p: number): Promise<{ hubdbTableId: string | null; algoliaIndex: string | null } | null>;
  getToken(p: number): Promise<string>;
  saveObject(indexName: string, record: Record<string, any>): Promise<unknown>;
  deleteObject(indexName: string, objectID: string): Promise<unknown>;
  http?: typeof fetch;
}

export interface VehicleRow {
  id: string;
  vin: string;
  stockNumber: string;
  year: number | null;
  make: string;
  model: string;
  condition: string;
  bodyType: string;
  trim: string;
  price: number | null;
  msrp: number | null;
  rebatePrice: number | null;
  miles: number | null;
  extColor: string;
  fuelType: string;
  description: string;
  photos: string[];
  status: string;
  /** False when the feed owns this row — editing it will take ownership. */
  manual: boolean;
}

function toRow(v: any, hasSource = true): VehicleRow {
  const val = v.values ?? {};
  return {
    id: String(v.id),
    vin: String(val.vin ?? ""),
    stockNumber: String(val.stock_number ?? ""),
    year: val.year ?? null,
    make: String(val.make ?? ""),
    model: String(val.model ?? ""),
    condition: String(val.condition ?? ""),
    bodyType: String(val.body_type ?? ""),
    trim: String(val.trim ?? ""),
    price: val.price ?? null,
    msrp: val.msrp ?? null,
    rebatePrice: val.rebate_price ?? null,
    miles: val.miles ?? null,
    extColor: String(val.ext_color ?? ""),
    fuelType: String(val.fuel_type ?? ""),
    description: String(val.description ?? ""),
    photos: val.photos ? String(val.photos).split("|").filter(Boolean) : [],
    status: String(val.status ?? "available"),
    // With no source column the sync runs feed-is-truth, so every row is feed-owned.
    // Reporting "Manual" there is not just wrong, it is backwards: it would tell a dealer
    // their feed vehicles are protected when the next sync will happily overwrite them.
    manual: hasSource ? val.source !== "feed" : false,
  };
}

/**
 * The dealer's current inventory, newest rows first. Search is applied here rather than by
 * HubDB so it can span VIN, stock number, make and model in one box — which is how a person
 * actually looks for a truck they half-remember.
 */
export async function listVehicles(
  deps: AdminDeps, portalId: number, opts: { query?: string; offset?: number; limit?: number } = {},
): Promise<{ rows: VehicleRow[]; total: number }> {
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.hubdbTableId) return { rows: [], total: 0 };
  const http = deps.http ?? fetch;
  const token = await deps.getToken(portalId);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const schema = await http(`${BASE}/tables/${dealer.hubdbTableId}/draft`, { headers });
  if (!schema.ok) throw new Error(`HubDB read table failed: ${schema.status}`);
  const cols: any = await schema.json();
  const columns = new Set<string>(Array.isArray(cols.columns) ? cols.columns.map((c: any) => String(c.name)) : []);
  const hasSource = columns.has("source");

  const all: any[] = [];
  let after = "";
  do {
    const res = await http(`${BASE}/tables/${dealer.hubdbTableId}/rows/draft?limit=1000${after ? `&after=${encodeURIComponent(after)}` : ""}`, { headers });
    if (!res.ok) throw new Error(`HubDB list rows failed: ${res.status}`);
    const json: any = await res.json();
    all.push(...(json.results ?? []));
    after = json.paging?.next?.after ?? "";
  } while (after);

  const q = (opts.query ?? "").trim().toLowerCase();
  const rows = all.map((r) => toRow(r, hasSource)).filter((r) =>
    !q || [r.vin, r.stockNumber, r.make, r.model, r.bodyType].some((f) => f.toLowerCase().includes(q)));

  const offset = Math.max(0, opts.offset ?? 0);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 25));
  return { rows: rows.slice(offset, offset + limit), total: rows.length };
}

export class InvalidEdit extends Error {}

/**
 * Remove a vehicle entirely: the HubDB row, its published page, and its search record.
 *
 * A feed-owned vehicle comes straight back on the next sync, because its VIN is still in the
 * feed — so the caller is told that happened rather than left to watch it reappear. For those,
 * marking the vehicle sold is the change that actually sticks.
 */
export async function deleteVehicle(
  deps: AdminDeps, portalId: number, rowId: string,
): Promise<{ vin: string; willReturnFromFeed: boolean }> {
  if (!rowId) throw new InvalidEdit("No vehicle selected.");
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.hubdbTableId) throw new InvalidEdit("Your inventory table isn't set up yet.");

  const http = deps.http ?? fetch;
  const token = await deps.getToken(portalId);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const table = `${BASE}/tables/${dealer.hubdbTableId}`;

  const cur = await http(`${table}/rows/${rowId}/draft`, { headers });
  if (!cur.ok) throw new InvalidEdit("That vehicle no longer exists. Refresh the list.");
  const before = toRow(await cur.json());

  const del = await http(`${table}/rows/${rowId}/draft`, { method: "DELETE", headers });
  if (!del.ok && del.status !== 404) throw new Error(`HubDB row delete failed: ${del.status} ${await del.text()}`);

  const pub = await http(`${table}/draft/publish`, { method: "POST", headers });
  if (!pub.ok) throw new Error(`HubDB publish failed: ${pub.status}`);

  // Remove it from search too, or the vehicle stays findable and links to a dead page.
  if (dealer.algoliaIndex && before.vin) await deps.deleteObject(dealer.algoliaIndex, before.vin);

  return { vin: before.vin, willReturnFromFeed: !before.manual };
}

const EDITABLE = ["stockNumber", "year", "make", "model", "condition", "bodyType", "trim", "price", "msrp", "rebatePrice", "miles", "extColor", "fuelType", "description", "photos", "status"] as const;

/**
 * Apply a dealer's edits to one row.
 *
 * The edit also takes ownership: the row is marked manual so the next sync leaves it alone.
 * Without that, the feed would overwrite the change within the hour and the dealer would
 * watch their correction silently disappear. The trade — this vehicle stops receiving feed
 * updates — is surfaced in the panel rather than decided quietly here.
 */
export async function updateVehicle(
  deps: AdminDeps, portalId: number, rowId: string, patch: Record<string, any>,
): Promise<{ id: string; vin: string; tookOwnership: boolean }> {
  if (!rowId) throw new InvalidEdit("No vehicle selected.");
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.hubdbTableId) throw new InvalidEdit("Your inventory table isn't set up yet.");

  const http = deps.http ?? fetch;
  const token = await deps.getToken(portalId);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const table = `${BASE}/tables/${dealer.hubdbTableId}`;

  const cur = await http(`${table}/rows/${rowId}/draft`, { headers });
  if (!cur.ok) throw new InvalidEdit("That vehicle no longer exists. Refresh the list.");
  const existing: any = await cur.json();
  const before = toRow(existing);

  const schema = await http(`${table}/draft`, { headers });
  if (!schema.ok) throw new Error(`HubDB read table failed: ${schema.status}`);
  const cols: any = await schema.json();
  const columns = new Set<string>(Array.isArray(cols.columns) ? cols.columns.map((c: any) => String(c.name)) : []);
  const hasSource = columns.has("source");

  const values: Record<string, any> = {};
  for (const key of EDITABLE) {
    if (!(key in patch)) continue;
    const raw = patch[key];
    switch (key) {
      case "year": {
        const y = Number(raw);
        if (!Number.isInteger(y) || y < 1900 || y > 2100) throw new InvalidEdit("Enter a four-digit year, for example 2026.");
        values.year = y; break;
      }
      case "price": values.price = parseMoney(raw === "" || raw == null ? undefined : String(raw)) ?? null; break;
      case "msrp": values.msrp = parseMoney(raw === "" || raw == null ? undefined : String(raw)) ?? null; break;
      case "rebatePrice": values.rebate_price = parseMoney(raw === "" || raw == null ? undefined : String(raw)) ?? null; break;
      case "miles": values.miles = parseCount(raw === "" || raw == null ? undefined : String(raw)) ?? null; break;
      case "condition": values.condition = normalizeCondition(String(raw ?? "")) ?? ""; break;
      case "photos": {
        const list = (Array.isArray(raw) ? raw : String(raw ?? "").split(/[\n,|]+/)).map((p: string) => String(p).trim()).filter(Boolean);
        const bad = list.find((p: string) => !/^https?:\/\//i.test(p));
        if (bad) throw new InvalidEdit(`Photo links must start with http(s):// — check "${String(bad).slice(0, 40)}".`);
        values.photos = list.join("|"); break;
      }
      case "status": values.status = String(raw) === "sold" ? "sold" : "available"; break;
      case "stockNumber": values.stock_number = String(raw ?? ""); break;
      case "bodyType": values.body_type = String(raw ?? ""); break;
      case "extColor": values.ext_color = String(raw ?? ""); break;
      case "fuelType": values.fuel_type = String(raw ?? ""); break;
      default: values[key] = String(raw ?? "");
    }
  }
  if (Object.keys(values).length === 0) throw new InvalidEdit("Nothing was changed.");

  // A hand-edit takes the row out of the feed's hands, or the next sync reverts it.
  const tookOwnership = hasSource && !before.manual;
  if (hasSource) values.source = "manual";

  const vehicle: Vehicle = {
    vin: before.vin,
    stockNumber: values.stock_number ?? before.stockNumber ?? undefined,
    year: values.year ?? before.year ?? NaN,
    make: values.make ?? before.make,
    model: values.model ?? before.model,
    condition: values.condition ?? before.condition ?? undefined,
    bodyType: values.body_type ?? before.bodyType ?? undefined,
    price: values.price ?? before.price ?? undefined,
    trim: values.trim ?? before.trim ?? undefined,
    msrp: values.msrp ?? before.msrp ?? undefined,
    rebatePrice: values.rebate_price ?? before.rebatePrice ?? undefined,
    miles: values.miles ?? before.miles ?? undefined,
    fuelType: values.fuel_type ?? before.fuelType ?? undefined,
    extColor: values.ext_color ?? before.extColor ?? undefined,
    photos: values.photos ? String(values.photos).split("|").filter(Boolean) : before.photos,
    status: (values.status ?? before.status) === "sold" ? "sold" : "available",
    category: String(existing.values?.category ?? "truck"),
    specs: {},
    description: values.description ?? before.description ?? undefined,
    locationId: existing.values?.location_id || undefined,
  };
  // The page address is derived from year/make/model, so it has to move with them.
  values.slug = slugify(vehicle);

  // HubDB rejects the whole row if it names a column the table does not have, so an older
  // table simply receives the fields it knows about rather than failing the edit outright.
  const writable = Object.fromEntries(Object.entries(values).filter(([k]) => columns.has(k)));
  if (Object.keys(writable).length === 0) throw new InvalidEdit("None of those fields exist on your inventory table yet.");

  const res = await http(`${table}/rows/${rowId}/draft`, {
    method: "PATCH", headers,
    body: JSON.stringify({ path: values.slug, name: `${vehicle.year} ${vehicle.make} ${vehicle.model}`, values: writable }),
  });
  if (!res.ok) throw new Error(`HubDB row update failed: ${res.status} ${await res.text()}`);

  const pub = await http(`${table}/draft/publish`, { method: "POST", headers });
  if (!pub.ok) throw new Error(`HubDB publish failed: ${pub.status}`);

  // Reindex now: the storefront reads Algolia, so an edit invisible to search is no edit.
  // Sold vehicles are removed rather than updated — the sync excludes them from the index,
  // and leaving one behind would keep a sold truck searchable and linkable.
  if (dealer.algoliaIndex && vehicle.vin) {
    if (vehicle.status === "sold") await deps.deleteObject(dealer.algoliaIndex, vehicle.vin);
    else await deps.saveObject(dealer.algoliaIndex, toAlgoliaRecord(vehicle));
  }
  return { id: rowId, vin: vehicle.vin, tookOwnership };
}
