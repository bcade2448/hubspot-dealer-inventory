import { slugify, type Vehicle } from "./vehicle.js";
import { diffInventory, isFeedOwned, FEED_SOURCE } from "./diff.js";
import { parseMoney } from "./adapters/field-map.js";

export type Http = typeof fetch;

export interface HubdbConfig {
  token: string;
  tableId: string;
  http?: Http;
  base?: string;
}

interface HubdbRow { id: string; values: Record<string, any>; }

export async function pushToHubdb(
  cfg: HubdbConfig,
  feed: Vehicle[],
): Promise<{ created: number; updated: number; unpublished: number; manual: Vehicle[] }> {
  const http = cfg.http ?? fetch;
  const base = cfg.base ?? "https://api.hubapi.com";
  const headers = {
    Authorization: `Bearer ${cfg.token}`,
    "Content-Type": "application/json",
  };
  const table = `${base}/cms/v3/hubdb/tables/${cfg.tableId}`;

  // Read-only schema check. A table provisioned before the `source` column existed cannot
  // express ownership, so every row would read as hand-managed and the feed would silently
  // stop updating anything. Fall back to the original feed-is-truth behaviour instead.
  const columns = await tableColumns(http, table, headers);
  const hasSource = columns.has("source");

  const existing = await getAllRows(http, table, headers);
  const byVin = new Map(existing.map((r) => [normVin(r.values.vin), r.id]));

  /**
   * Ownership of a row, allowing for two states the column alone cannot express.
   *
   * No column: ownership is inexpressible, so the feed owns everything — the original
   * behaviour, rather than classifying the whole inventory as hand-managed and freezing it.
   *
   * Column present but nothing stamped: it was just added to an existing table. Every row
   * reads blank, which would freeze the same way. Rows whose VIN is in the current feed are
   * adopted as feed-owned on this one run; rows absent from the feed stay blank and remain
   * protected — the distinction the earlier provisioning backfill got wrong, since it
   * stamped exactly the rows the sync would then retire.
   */
  const feedVins = new Set(feed.map((v) => normVin(v.vin)));
  const unmigrated = hasSource && existing.length > 0 && !existing.some((r) => r.values.source === FEED_SOURCE);
  const ownerOf = (r: HubdbRow): string | undefined => {
    if (!hasSource) return FEED_SOURCE;
    if (unmigrated && feedVins.has(normVin(r.values.vin))) return FEED_SOURCE;
    return r.values.source;
  };

  const rows = existing.map((r) => ({ vin: normVin(r.values.vin), source: ownerOf(r) }));
  const diff = diffInventory(feed.map((v) => ({ ...v, vin: normVin(v.vin) })), rows);

  // Hand-managed rows are returned so the caller can index them alongside the feed.
  // Without this they would live in HubDB but be absent from search — the storefront
  // reads Algolia, so an unindexed vehicle is effectively invisible.
  const manual = !hasSource ? [] : existing
    .filter((r) => !isFeedOwned(ownerOf(r)))
    .map((r) => rowToVehicle(r.values))
    // Algolia keys on objectID: vin. HubDB's "Add row" enforces nothing, so a blank VIN is
    // easy to produce by hand — and two of them would silently overwrite each other in the
    // index. Skip them here rather than lose a vehicle without a trace.
    .filter((v) => v.vin.length > 0);

  const toCreate = diff.toUpsert.filter((v) => !byVin.has(v.vin));
  const toUpdate = diff.toUpsert.filter((v) => byVin.has(v.vin));
  const toSell = diff.toUnpublishVins.filter((vin) => byVin.has(vin));

  if (toCreate.length) {
    await batch(http, table, headers, "create",
      toCreate.map((v) => ({ path: slugify(v), name: displayName(v), values: toRow(v, columns) })));
  }
  if (toUpdate.length) {
    await batch(http, table, headers, "update",
      toUpdate.map((v) => ({ id: byVin.get(v.vin), path: slugify(v), name: displayName(v), values: toRow(v, columns) })));
  }
  if (toSell.length) {
    await batch(http, table, headers, "update",
      toSell.map((vin) => ({ id: byVin.get(vin), values: { status: "sold" } })));
  }

  const pub = await http(`${table}/draft/publish`, { method: "POST", headers });
  if (!pub.ok) throw new Error(`HubDB publish failed: ${pub.status} ${await pub.text()}`);

  return { created: toCreate.length, updated: toUpdate.length, unpublished: toSell.length, manual };
}

/**
 * Every value here is hand-typed by a dealer in HubDB's editor, so nothing is trusted.
 * A bad cell must cost that one vehicle its facets — never the sync: HubDB is published
 * before Algolia is indexed, so a throw here would leave the two permanently diverged
 * and would repeat every hour until a human found the offending cell.
 */
function parseSpecs(raw: unknown): Record<string, string | number> {
  const specs: Record<string, string | number> = {};
  let parsed: unknown;
  try {
    parsed = raw ? JSON.parse(String(raw)) : {};
  } catch {
    return specs;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return specs;
  let budget = 4000; // keeps the vehicle well inside Algolia's per-record size limit
  for (const [k, val] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof val !== "string" && typeof val !== "number") continue;
    budget -= k.length + String(val).length;
    if (budget < 0) break;
    specs[k] = val;
  }
  return specs;
}

function rowToVehicle(values: Record<string, any>): Vehicle {
  const specs = parseSpecs(values.specs);
  return {
    vin: normVin(values.vin),
    stockNumber: values.stock_number || undefined,
    year: Number(values.year),
    make: String(values.make ?? ""),
    model: String(values.model ?? ""),
    condition: values.condition || undefined,
    bodyType: values.body_type || undefined,
    // A zero price means "ask us", not "free": leaving it as 0 would sort the vehicle as the
    // cheapest on the lot and place it inside the lowest price-range filter.
    price: parseMoney(values.price == null ? undefined : String(values.price)),
    trim: values.trim || undefined,
    msrp: parseMoney(values.msrp == null ? undefined : String(values.msrp)),
    rebatePrice: parseMoney(values.rebate_price == null ? undefined : String(values.rebate_price)),
    miles: values.miles ?? undefined,
    fuelType: values.fuel_type || undefined,
    extColor: values.ext_color || undefined,
    photos: values.photos ? String(values.photos).split("|").filter(Boolean) : [],
    status: values.status === "sold" ? "sold" : "available",
    locationId: values.location_id || undefined,
    category: String(values.category ?? ""),
    specs,
    description: values.description || undefined,
  };
}

function displayName(v: Vehicle): string {
  return `${v.year} ${v.make} ${v.model}`;
}

/** VINs are compared across a hand-typed cell and a feed column; normalise both sides or
 *  " 1htm…" creates a duplicate row, a duplicate page, and a duplicate search record. */
function normVin(x: unknown): string {
  return String(x ?? "").trim().toUpperCase();
}

/** The column names the dealer's table actually has. Writes are filtered to these, so a
 *  table provisioned before a column existed is written to correctly rather than erroring. */
async function tableColumns(http: Http, table: string, headers: Record<string, string>): Promise<Set<string>> {
  const res = await http(`${table}/draft`, { headers });
  if (!res.ok) throw new Error(`HubDB read table failed: ${res.status} ${await res.text()}`);
  const t: any = await res.json();
  if (!Array.isArray(t.columns)) throw new Error("HubDB read table: no columns in response");
  return new Set(t.columns.map((c: any) => String(c.name)));
}

function toRow(v: Vehicle, columns: Set<string>): Record<string, any> {
  const all: Record<string, any> = {
    source: FEED_SOURCE,
    vin: v.vin,
    stock_number: v.stockNumber ?? "",
    year: v.year,
    make: v.make,
    model: v.model,
    condition: v.condition ?? "",
    body_type: v.bodyType ?? "",
    price: v.price ?? null,
    trim: v.trim ?? "",
    msrp: v.msrp ?? null,
    rebate_price: v.rebatePrice ?? null,
    miles: v.miles ?? null,
    fuel_type: v.fuelType ?? "",
    ext_color: v.extColor ?? "",
    photos: v.photos.join("|"),
    status: v.status,
    location_id: v.locationId ?? "",
    category: v.category,
    specs: JSON.stringify(v.specs),
    slug: slugify(v),
    description: v.description ?? "",
  };
  // Never write a column the table does not have: HubDB rejects the whole batch, which would
  // fail every sync for a dealer whose table predates a newer field.
  return Object.fromEntries(Object.entries(all).filter(([k]) => columns.has(k)));
}

async function getAllRows(http: Http, table: string, headers: Record<string, string>): Promise<HubdbRow[]> {
  const rows: HubdbRow[] = [];
  let after = "";
  do {
    const url = `${table}/rows?limit=1000${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const res = await http(url, { headers });
    if (!res.ok) throw new Error(`HubDB get rows failed: ${res.status} ${await res.text()}`);
    const json: any = await res.json();
    rows.push(...json.results);
    after = json.paging?.next?.after ?? "";
  } while (after);
  return rows;
}

async function batch(
  http: Http, table: string, headers: Record<string, string>,
  op: "create" | "update", inputs: any[],
): Promise<void> {
  for (let i = 0; i < inputs.length; i += 100) {
    const chunk = inputs.slice(i, i + 100);
    const res = await http(`${table}/rows/draft/batch/${op}`, {
      method: "POST", headers, body: JSON.stringify({ inputs: chunk }),
    });
    if (!res.ok) throw new Error(`HubDB batch ${op} failed: ${res.status} ${await res.text()}`);
  }
}
