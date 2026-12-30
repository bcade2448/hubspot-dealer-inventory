import { createClient } from "@supabase/supabase-js";
import { algoliasearch } from "algoliasearch";
import { exchangeCode } from "../../lib/oauth.js";
import { makeDB } from "../../lib/dealers.js";
import { createInventoryTable } from "../../lib/provision.js";
import { handleInstall } from "../../lib/install.js";
import { pushTheme, createInventoryPage } from "../../lib/cms-provision.js";
import { ensureIndexSettings } from "../../lib/algolia-settings.js";
import { ensureLeadForm } from "../../lib/lead-form.js";

const cfg = () => ({
  clientId: process.env.HUBSPOT_CLIENT_ID!, clientSecret: process.env.HUBSPOT_CLIENT_SECRET!,
  redirectUri: process.env.HUBSPOT_REDIRECT_URI!,
});

export default async function handler(req: any, res: any) {
  try {
    const code = req.query.code as string;
    if (!code) return res.status(400).send("missing code");
    const db = makeDB(createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as any);
    await handleInstall({
      exchange: (c) => exchangeCode(cfg(), c),
      portalIdFromToken: async (tok) => {
        const r = await fetch(`https://api.hubapi.com/oauth/v1/access-tokens/${tok}`);
        if (!r.ok) throw new Error(`token info ${r.status}`);
        return (await r.json()).hub_id as number;
      },
      db: db as any,
      provisionTable: (tok) => createInventoryTable(tok),
      pushTheme: (tok, indexName, leadFormId, portalId) => pushTheme(tok, process.env.ASSET_BASE_URL!, {
        appId: process.env.ALGOLIA_APP_ID!,
        searchKey: process.env.ALGOLIA_SEARCH_KEY!,
        indexName,
        portalId: String(portalId),
        leadFormId: leadFormId ?? "",
      }),
      ensureLeadForm: (tok) => ensureLeadForm(tok),
      ensureIndexSettings: (indexName) => ensureIndexSettings(algoliasearch(process.env.ALGOLIA_APP_ID!, process.env.ALGOLIA_ADMIN_KEY!) as any, indexName),
      createPage: (tok, tableId) => createInventoryPage(tok, tableId),
    }, code);
    res.redirect(302, "https://app.hubspot.com/");
  } catch (e: any) {
    console.error("oauth callback error:", e);
    res.status(500).send("Install failed. Please try again or contact support.");
  }
}
