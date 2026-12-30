/**
 * Index configuration. Without this an index still accepts records and still answers text
 * queries, so a sync looks entirely healthy — but every facet returns nothing, which silently
 * empties the whole filter sidebar and breaks any filtered query. It has to be applied
 * explicitly; Algolia infers none of it.
 */
export const INDEX_SETTINGS = {
  // Ordered: a VIN or stock number match should beat a word appearing in a description.
  searchableAttributes: [
    "unordered(vin)",
    "unordered(stockNumber)",
    "make",
    "model",
    "trim",
    "bodyType",
    "unordered(description)",
  ],
  // `searchable()` lets a dealer type into the make/model filters when the list is long.
  // The numeric attributes are here because range filtering needs them faceted too.
  attributesForFaceting: [
    "searchable(make)",
    "searchable(model)",
    "bodyType",
    "condition",
    "fuelType",
    "extColor",
    "locationId",
    "category",
    "trim",
    "price",
    "miles",
    "year",
  ],
  // Newest first, then cheapest, when relevance ties — which it does for an empty query.
  customRanking: ["desc(year)", "asc(price)"],
  attributesToSnippet: ["description:30"],
} as const;

export interface SettingsClient {
  setSettings(input: { indexName: string; indexSettings: Record<string, unknown> }): Promise<unknown>;
}

/**
 * Idempotent: Algolia applies the same settings repeatedly without complaint, so this runs on
 * install and again whenever a dealer saves settings — which is what carries the fix to
 * indexes created before these settings existed.
 */
export async function ensureIndexSettings(client: SettingsClient, indexName: string): Promise<void> {
  if (!indexName) throw new Error("ensureIndexSettings requires an index name");
  await client.setSettings({ indexName, indexSettings: { ...INDEX_SETTINGS } });
}
