import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { renderTemplate, type SearchConfig } from "./page-template.js";

export type Http = typeof fetch;
const BASE = "https://api.hubapi.com";
const THEME_DIR = "dealer-inventory-theme";
const TEMPLATE_PATH = `${THEME_DIR}/templates/inventory-dynamic.html`;

// theme.json makes the folder a real theme; fields.json defines its settings schema —
// without them the template's `theme.palette.*` / `theme.page_title` hooks resolve to
// nothing and the dealer has no editor to change colors or the page heading.
const THEME_JSON = readFileSync(fileURLToPath(new URL("../templates/theme.json", import.meta.url)), "utf8");
const FIELDS_JSON = readFileSync(fileURLToPath(new URL("../templates/fields.json", import.meta.url)), "utf8");

function auth(token: string) { return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }; }

async function putFile(token: string, path: string, content: string, http: Http): Promise<void> {
  // The Source Code API expects multipart/form-data with the content as a `file` field
  // (a raw-string PUT returns 415). fetch sets the multipart Content-Type + boundary itself.
  const form = new FormData();
  form.append("file", new Blob([content], { type: "text/plain" }), path.split("/").pop()!);
  const res = await http(`${BASE}/cms/v3/source-code/published/content/${path}`, {
    method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: form,
  });
  if (!res.ok) throw new Error(`theme push failed for ${path}: ${res.status}`);
}

export async function pushTheme(token: string, assetBase: string, search: SearchConfig, http: Http = fetch): Promise<void> {
  if (!assetBase || !/^https:\/\//.test(assetBase)) {
    throw new Error("ASSET_BASE_URL must be a non-empty https URL");
  }
  const template = renderTemplate(assetBase, search); // validates config before anything uploads
  // Re-pushing the schema files is safe: a dealer's chosen colors/title are stored as theme
  // settings VALUES, separate from this schema, and survive every re-push.
  await putFile(token, `${THEME_DIR}/theme.json`, THEME_JSON, http);
  await putFile(token, `${THEME_DIR}/fields.json`, FIELDS_JSON, http);
  await putFile(token, TEMPLATE_PATH, template, http);
}

export async function createInventoryPage(token: string, tableId: string, http: Http = fetch): Promise<string> {
  const res = await http(`${BASE}/cms/v3/pages/site-pages`, {
    method: "POST", headers: auth(token),
    body: JSON.stringify({ name: "Inventory", slug: "inventory", templatePath: TEMPLATE_PATH, dynamicPageHubDbTableId: tableId, state: "DRAFT" }),
  });
  if (!res.ok) throw new Error(`page create failed: ${res.status}`);
  const { id } = (await res.json()) as { id: string };
  return id;
}

export async function publishPage(token: string, pageId: string, now: string, http: Http = fetch): Promise<string> {
  const res = await http(`${BASE}/cms/v3/pages/site-pages/${pageId}`, {
    method: "PATCH", headers: auth(token), body: JSON.stringify({ state: "PUBLISHED", publishDate: now }),
  });
  if (!res.ok) throw new Error(`page publish failed: ${res.status}`);
  const { url } = (await res.json()) as { url: string };
  return url;
}
