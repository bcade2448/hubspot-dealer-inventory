// Dev tool: seed Algolia directly from a CSV (no HubSpot needed), so the search
// UI can render real trucks before the HubDB side is wired. Reuses the worker's
// csvAdapter + indexToAlgolia. Run: node --import tsx --env-file=.env src/seed-algolia.ts ../seed/sample-trucks.csv
import { readFileSync } from "node:fs";
import { algoliasearch } from "algoliasearch";
import { csvAdapter } from "./adapters/csv.js";
import { indexToAlgolia } from "./algolia.js";

const csvPath = process.argv[2] ?? "../seed/sample-trucks.csv";
const appId = process.env.ALGOLIA_APP_ID;
const adminKey = process.env.ALGOLIA_ADMIN_KEY;
const indexName = process.env.ALGOLIA_INDEX ?? "inventory";
if (!appId || !adminKey) throw new Error("Set ALGOLIA_APP_ID and ALGOLIA_ADMIN_KEY (see sync/.env)");

const vehicles = csvAdapter(readFileSync(csvPath, "utf8"));
const client = algoliasearch(appId, adminKey);

await indexToAlgolia({ replaceAllObjects: (i) => client.replaceAllObjects(i) }, indexName, vehicles);
await client.setSettings({
  indexName,
  indexSettings: {
    searchableAttributes: ["make", "model", "year", "vin", "stockNumber", "bodyType", "description"],
    attributesForFaceting: [
      "make", "model", "condition", "bodyType", "category", "fuelType",
      "locationId", "year", "spec_engine_make", "spec_transmission",
      "spec_axles", "spec_suspension",
    ],
    customRanking: ["desc(year)"],
    replicas: [`${indexName}_price_asc`, `${indexName}_price_desc`, `${indexName}_year_desc`],
  },
});
const R = ["typo", "geo", "words", "filters", "proximity", "attribute", "exact", "custom"];
await client.setSettings({ indexName: `${indexName}_price_asc`, indexSettings: { ranking: ["asc(price)", ...R] } });
await client.setSettings({ indexName: `${indexName}_price_desc`, indexSettings: { ranking: ["desc(price)", ...R] } });
await client.setSettings({ indexName: `${indexName}_year_desc`, indexSettings: { ranking: ["desc(year)", ...R] } });
console.log(`Seeded ${vehicles.length} vehicles + facets + 3 sort replicas to Algolia index "${indexName}".`);
