import { createClient } from "@supabase/supabase-js";
import { algoliasearch } from "algoliasearch";
import { verifyHubSpotSignature } from "../lib/hubspot-signature.js";
import { makeDB } from "../lib/dealers.js";
import { getSettings, saveSettings, publishInventoryPage, refreshDealerTheme } from "../lib/settings.js";
import { validateFeed } from "../lib/feed-validate.js";
import { syncDealer } from "../lib/sync-dealer.js";
import { withToken } from "../lib/token.js";
import { refresh } from "../lib/oauth.js";
import { safeFetch } from "../lib/safe-fetch.js";
import { publishPage, pushTheme } from "../lib/cms-provision.js";
import { addManualVehicle, InvalidVehicle } from "../lib/manual-vehicle.js";
import { ensureIndexSettings } from "../lib/algolia-settings.js";
import { ensureLeadForm } from "../lib/lead-form.js";
import { mintTicket } from "../lib/upload-ticket.js";
import { listVehicles, updateVehicle, deleteVehicle, InvalidEdit } from "../lib/vehicle-admin.js";
import { adapterFor } from "../lib/feed-adapters.js";
import { runSync } from "../../sync/src/sync.js";
import { deactivateDealer } from "../lib/deactivate.js";

export const config = { api: { bodyParser: false } };

// Collect Buffers and decode once: `data += chunk` decodes each chunk independently,
// so a multi-byte UTF-8 character split across a chunk boundary becomes replacement
// characters and the HMAC no longer matches the body HubSpot signed (intermittent 401s).
function readRawBody(req: any, max = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let len = 0;
    req.on("data", (c: Buffer) => {
      len += c.length;
      if (len > max) { reject(new Error("body too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function algolia() { return algoliasearch(process.env.ALGOLIA_APP_ID!, process.env.ALGOLIA_ADMIN_KEY!); }
function oauthCfg() { return { clientId: process.env.HUBSPOT_CLIENT_ID!, clientSecret: process.env.HUBSPOT_CLIENT_SECRET!, redirectUri: process.env.HUBSPOT_REDIRECT_URI! }; }

export default async function handler(req: any, res: any) {
  const rawBody = req.method === "GET" ? "" : await readRawBody(req);
  const uri = `https://${req.headers["host"]}${req.url}`;
  const ok = verifyHubSpotSignature(process.env.HUBSPOT_CLIENT_SECRET ?? "", {
    method: req.method, uri, rawBody,
    signature: req.headers["x-hubspot-signature-v3"] ?? "",
    timestamp: req.headers["x-hubspot-request-timestamp"] ?? "",
  });
  if (!ok) {
    // Never logs the secret, the digest, or the query string — HubSpot appends
    // userEmail to it, and rejected requests should not park PII in log retention.
    console.error("settings 401", JSON.stringify({
      method: req.method, path: new URL(uri).pathname, bodyLen: rawBody.length,
      hasSig: Boolean(req.headers["x-hubspot-signature-v3"]),
      ts: req.headers["x-hubspot-request-timestamp"], now: Date.now(),
    }));
    return res.status(401).send("unauthorized");
  }

  const portalId = Number(req.query.portalId);
  if (!Number.isFinite(portalId)) return res.status(400).send("bad portalId");

  try {
    const db = makeDB(createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as any);
    const alg = algolia();
    if (req.method === "GET") {
      const s = await getSettings(db, portalId);
      if (!s) return res.status(404).send("not found");
      return res.status(200).json(s);
    }
    if (req.method === "POST") {
      const body = rawBody ? JSON.parse(rawBody) : {};
      if (body.action === "publish") {
        const r = await publishInventoryPage({
          getDealer: (p) => db.getDealer(p),
          getToken: (p) => withToken({ getDealer: (x) => db.getDealer(x), setTokens: (x, t) => db.setTokens(x, t), refresh: (rt) => refresh(oauthCfg(), rt) }, p),
          publishPage: (t, id, now) => publishPage(t, id, now),
          setPagePublished: (p, b) => db.setPagePublished(p, b),
          now: () => new Date().toISOString(),
        }, portalId);
        return res.status(200).json(r);
      }
      if (body.action === "uploadTicket") {
        return res.status(200).json({ ticket: mintTicket(portalId) });
      }
      if (body.action === "uploadResults") {
        return res.status(200).json({ urls: await db.takeUploadResults(String(body.ticket ?? ""), portalId) });
      }
      if (body.action === "listVehicles" || body.action === "updateVehicle" || body.action === "deleteVehicle") {
        const admin = {
          getDealer: (p: number) => db.getDealer(p),
          getToken: (p: number) => withToken({ getDealer: (x: number) => db.getDealer(x), setTokens: (x: number, t: any) => db.setTokens(x, t), refresh: (rt: string) => refresh(oauthCfg(), rt) }, p),
          saveObject: (indexName: string, record: any) => alg.saveObject({ indexName, body: record }) as any,
          deleteObject: (indexName: string, objectID: string) => alg.deleteObject({ indexName, objectID }) as any,
        };
        try {
          if (body.action === "listVehicles") {
            return res.status(200).json(await listVehicles(admin, portalId, { query: body.query, offset: body.offset, limit: body.limit }));
          }
          if (body.action === "deleteVehicle") {
            return res.status(200).json(await deleteVehicle(admin, portalId, String(body.rowId ?? "")));
          }
          return res.status(200).json(await updateVehicle(admin, portalId, String(body.rowId ?? ""), body.patch ?? {}));
        } catch (e: any) {
          if (e instanceof InvalidEdit) return res.status(422).json({ error: e.message });
          throw e;
        }
      }
      if (body.action === "addVehicle") {
        try {
          const r = await addManualVehicle({
            getDealer: (p) => db.getDealer(p),
            getToken: (p) => withToken({ getDealer: (x) => db.getDealer(x), setTokens: (x, t) => db.setTokens(x, t), refresh: (rt) => refresh(oauthCfg(), rt) }, p),
            saveObject: (indexName, record) => alg.saveObject({ indexName, body: record }) as any,
          }, portalId, body.vehicle ?? {});
          return res.status(200).json(r);
        } catch (e: any) {
          // Anything the dealer can fix is a 422 with the message; everything else is a real fault.
          if (e instanceof InvalidVehicle) return res.status(422).json({ error: e.message });
          throw e;
        }
      }
      const feedUrl = String(body.feedUrl ?? ""), feedFormat = String(body.feedFormat ?? "csv");

      // Credentials are write-only: the panel sends them when changed, sends nothing to keep
      // the stored pair, and sends an explicit clear to remove them. They are never returned.
      const existing = await db.getDealer(portalId);
      let auth = existing?.feedAuth ?? undefined;
      if (body.feedAuth === null) auth = undefined;
      else if (body.feedAuth?.username) {
        auth = { username: String(body.feedAuth.username), password: String(body.feedAuth.password ?? "") };
      }

      const v = await validateFeed(feedUrl, feedFormat, { auth });
      if (!v.ok) return res.status(422).json({ error: v.error });
      await saveSettings(db, portalId, { feedUrl, feedFormat });
      if (body.feedAuth !== undefined) await db.setFeedAuth(portalId, auth ?? null);

      // Carry template updates to dealers who installed before them. Never let this fail the
      // sync the dealer actually asked for — a stale page is better than a broken save.
      try {
        await refreshDealerTheme({
          getDealer: (p) => db.getDealer(p),
          getToken: (p) => withToken({ getDealer: (x) => db.getDealer(x), setTokens: (x, t) => db.setTokens(x, t), refresh: (rt) => refresh(oauthCfg(), rt) }, p),
          pushTheme: (tok, indexName, leadFormId, pid) => pushTheme(tok, process.env.ASSET_BASE_URL!, {
            appId: process.env.ALGOLIA_APP_ID!,
            searchKey: process.env.ALGOLIA_SEARCH_KEY!,
            indexName,
            portalId: String(pid),
            leadFormId: leadFormId ?? "",
          }),
          ensureLeadForm: (tok) => ensureLeadForm(tok),
          ensureIndexSettings: (indexName) => ensureIndexSettings(alg as any, indexName),
          setLeadFormId: (p, id) => db.setLeadFormId(p, id),
        }, portalId);
      } catch (e: any) {
        console.error("theme refresh failed", portalId, e?.message ?? e);
      }

      let result: any;
      try {
        result = await syncDealer({
          getDealer: (p) => db.getDealer(p),
          getToken: (p) => withToken({ getDealer: (x) => db.getDealer(x), setTokens: (x, t) => db.setTokens(x, t), refresh: (rt) => refresh(oauthCfg(), rt) }, p),
          runSync,
          algoliaIndex: { replaceAllObjects: (i: any) => alg.replaceAllObjects(i) },
          fetchFeed: (u: string) => safeFetch(u, fetch, auth),
          adapterFor,
          insertSyncRun: (p, r) => db.insertSyncRun(p, r),
          setLastSync: (p) => db.setLastSync(p),
          ensureIndexSettings: (indexName) => ensureIndexSettings(alg as any, indexName),
          deactivate: (p) => deactivateDealer({ getDealer: (x) => db.getDealer(x), setStatus: (x, s) => db.setStatus(x, s), deleteIndex: (n) => alg.deleteIndex({ indexName: n }) as any }, p),
        }, portalId);
      } catch (e: any) {
        result = { error: String(e?.message ?? e) };
      }
      const lastSync = await db.getLastSyncRun(portalId);
      return res.status(200).json({ result, lastSync, coverage: v.coverage });
    }
    return res.status(405).send("method not allowed");
  } catch (e: any) {
    console.error("settings error", portalId, e?.message ?? e);
    return res.status(500).send("settings failed");
  }
}
