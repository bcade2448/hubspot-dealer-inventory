import { algoliasearch } from "algoliasearch";
import { runSync, type SyncConfig } from "./sync.js";

function required(name: string): string {
  const val = process.env[name];
  if (!val) throw new Error(`Missing env var: ${name}`);
  return val;
}

async function main() {
  const cfg: SyncConfig = {
    feedUrl: required("FEED_URL"),
    hubspot: { token: required("HUBSPOT_TOKEN"), tableId: required("HUBDB_TABLE_ID") },
    algolia: { indexName: required("ALGOLIA_INDEX") },
  };
  const client = algoliasearch(required("ALGOLIA_APP_ID"), required("ALGOLIA_ADMIN_KEY"));

  const result = await runSync(cfg, {
    algoliaIndex: { replaceAllObjects: (input) => client.replaceAllObjects(input) },
  });
  console.log(`Sync complete:`, result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
