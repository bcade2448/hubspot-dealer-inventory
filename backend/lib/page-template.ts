import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const TEMPLATE = readFileSync(fileURLToPath(new URL("../templates/inventory-dynamic.html", import.meta.url)), "utf8");
const PLACEHOLDERS = ["__ASSET_BASE__", "__ALGOLIA_APP_ID__", "__ALGOLIA_SEARCH_KEY__", "__ALGOLIA_INDEX__", "__PORTAL_ID__", "__LEAD_FORM_ID__"] as const;
for (const p of PLACEHOLDERS) {
  if (!TEMPLATE.includes(p)) throw new Error(`page template failed to load or is missing the ${p} placeholder`);
}

export interface SearchConfig {
  appId: string;
  searchKey: string;
  /** This dealer's own index — substituting the wrong one publishes another portal's inventory. */
  indexName: string;
  portalId: string;
  /** Empty until the inquiry form is provisioned; the widget degrades rather than lying. */
  leadFormId?: string;
}

export function renderTemplate(assetBase: string, search: SearchConfig): string {
  // These values land inside a JS string literal in the published page. They are our own
  // config rather than user input, so reject anything that could break out of the literal
  // instead of escaping it — a malformed value should fail the push, not ship a broken page.
  for (const [k, v] of Object.entries(search)) {
    if (k === "leadFormId" && !v) continue; // optional: not every portal has one yet
    if (!v || !/^[A-Za-z0-9._-]+$/.test(v)) throw new Error(`invalid Algolia ${k} for page template`);
  }
  return TEMPLATE
    .replaceAll("__ASSET_BASE__", assetBase)
    .replaceAll("__ALGOLIA_APP_ID__", search.appId)
    .replaceAll("__ALGOLIA_SEARCH_KEY__", search.searchKey)
    .replaceAll("__ALGOLIA_INDEX__", search.indexName)
    .replaceAll("__PORTAL_ID__", search.portalId)
    .replaceAll("__LEAD_FORM_ID__", search.leadFormId ?? "");
}
