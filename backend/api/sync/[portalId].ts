import { createClient } from "@supabase/supabase-js";
import { algoliasearch } from "algoliasearch";
import { runSync } from "../../../sync/src/sync.js";
import { adapterFor } from "../../lib/feed-adapters.js";
import { makeDB } from "../../lib/dealers.js";
import { withToken } from "../../lib/token.js";
import { syncDealer } from "../../lib/sync-dealer.js";
import { refresh } from "../../lib/oauth.js";
import { safeFetch } from "../../lib/safe-fetch.js";
import { ensureIndexSettings } from "../../lib/algolia-settings.js";
import { deactivateDealer } from "../../lib/deactivate.js";

function client() { return algoliasearch(process.env.ALGOLIA_APP_ID!, process.env.ALGOLIA_ADMIN_KEY!); }
function cfg() { return { clientId: process.env.HUBSPOT_CLIENT_ID!, clientSecret: process.env.HUBSPOT_CLIENT_SECRET!, redirectUri: process.env.HUBSPOT_REDIRECT_URI! }; }

export default async function handler(req: any, res: any) {
  if (!process.env.SYNC_SECRET || req.headers["x-sync-secret"] !== process.env.SYNC_SECRET) return res.status(401).send("unauthorized");
  const portalId = Number(req.query.portalId);
  try {
    const db = makeDB(createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as any);
    const algolia = client();
    const result = await syncDealer({
      getDealer: (p) => db.getDealer(p),
      getToken: (p) => withToken({ getDealer: (x) => db.getDealer(x), setTokens: (x, t) => db.setTokens(x, t), refresh: (rt) => refresh(cfg(), rt) }, p),
      runSync,
      algoliaIndex: { replaceAllObjects: (i: any) => algolia.replaceAllObjects(i) },
      // The hourly cron runs this too, so a protected feed must stay reachable long after
      // the dealer saved its credentials — otherwise it syncs once and 401s every hour after.
      fetchFeed: async (url) => safeFetch(url, fetch, (await db.getDealer(portalId))?.feedAuth ?? undefined),
      adapterFor,
      insertSyncRun: (p, r) => db.insertSyncRun(p, r),
      setLastSync: (p) => db.setLastSync(p),
      ensureIndexSettings: (indexName) => ensureIndexSettings(algolia as any, indexName),
      deactivate: (p) => deactivateDealer({
        getDealer: (x) => db.getDealer(x),
        setStatus: (x, s) => db.setStatus(x, s),
        deleteIndex: (name) => algolia.deleteIndex({ indexName: name }).then(() => {}),
      }, p),
    }, portalId);
    res.status(200).json(result);
  } catch (e: any) {
    console.error("sync error", portalId, e?.message ?? e);
    res.status(500).send("sync failed");
  }
}
