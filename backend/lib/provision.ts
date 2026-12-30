import { INVENTORY_TABLE, OPTIONAL_COLUMNS } from "./inventory-table.js";

export type Http = typeof fetch;
const BASE = "https://api.hubapi.com/cms/v3/hubdb";

export async function createInventoryTable(token: string, http: Http = fetch): Promise<string> {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const res = await http(`${BASE}/tables`, { method: "POST", headers, body: JSON.stringify(INVENTORY_TABLE) });

  // A table named "inventory" already exists on this portal (a prior partial install,
  // or a manually-created table). Adopt it if compatible instead of failing.
  if (res.status === 409) {
    const body: any = await res.json().catch(() => null);
    if (body?.category === "OBJECT_ALREADY_EXISTS") return adoptExistingTable(token, http);
    throw new Error(`HubDB create table failed: 409 ${JSON.stringify(body)}`);
  }
  if (!res.ok) throw new Error(`HubDB create table failed: ${res.status} ${await res.text()}`);

  const { id } = (await res.json()) as { id: string };
  const pub = await http(`${BASE}/tables/${id}/draft/publish`, { method: "POST", headers });
  if (!pub.ok) throw new Error(`HubDB publish failed: ${pub.status} ${await pub.text()}`);
  return id;
}

// Fetch the existing "inventory" table by name and adopt its id — but only if its schema
// is compatible (every expected column present with the right type, and useForPages on),
// so we never bind the app + sync to an incompatible table. Fail loudly otherwise.
async function adoptExistingTable(token: string, http: Http): Promise<string> {
  const res = await http(`${BASE}/tables/${INVENTORY_TABLE.name}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`HubDB adopt: cannot fetch existing "${INVENTORY_TABLE.name}" table: ${res.status} ${await res.text()}`);
  const t: any = await res.json();
  if (!Array.isArray(t.columns)) throw new Error(`HubDB adopt: "${INVENTORY_TABLE.name}" returned no columns`);
  const have = new Map<string, string>(t.columns.map((c: any) => [c.name, c.type]));
  // Columns introduced after the first release are optional: an older table is still
  // adoptable and still syncs, with writes omitting whatever it does not have.
  const missing = INVENTORY_TABLE.columns.filter((c) => !OPTIONAL_COLUMNS.has(c.name) && !have.has(c.name)).map((c) => c.name);
  const mistyped = INVENTORY_TABLE.columns.filter((c) => have.has(c.name) && have.get(c.name) !== c.type).map((c) => c.name);
  if (missing.length || mistyped.length || !t.useForPages) {
    throw new Error(
      `HubDB table "${INVENTORY_TABLE.name}" already exists but is incompatible ` +
        `(missing=[${missing}] mistyped=[${mistyped}] useForPages=${t.useForPages}). ` +
        `Rename or migrate the existing table before installing.`,
    );
  }
  return String(t.id);
}
