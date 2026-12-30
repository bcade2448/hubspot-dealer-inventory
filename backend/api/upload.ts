import { createClient } from "@supabase/supabase-js";
import { makeDB } from "../lib/dealers.js";
import { withToken } from "../lib/token.js";
import { refresh } from "../lib/oauth.js";
import { verifyTicket } from "../lib/upload-ticket.js";
import { uploadImage } from "../lib/hubspot-files.js";

export const config = { api: { bodyParser: { sizeLimit: "10mb" } } };

function oauthCfg() {
  return { clientId: process.env.HUBSPOT_CLIENT_ID!, clientSecret: process.env.HUBSPOT_CLIENT_SECRET!, redirectUri: process.env.HUBSPOT_REDIRECT_URI! };
}

/**
 * Receives images from the iframe uploader. That page is plain hosted HTML — HubSpot does
 * not sign its requests — so the caller proves which portal it belongs to with a short-lived
 * signed ticket minted by the settings panel.
 *
 * Files arrive base64-encoded rather than as multipart: the browser has already resized them,
 * and JSON avoids parsing multipart in a serverless handler for no benefit.
 */
export default async function handler(req: any, res: any) {
  // The uploader is same-origin with this API, so no CORS grant is needed or given.
  if (req.method !== "POST") return res.status(405).json({ error: "method not allowed" });

  const { ticket, files } = req.body ?? {};
  const portalId = verifyTicket(String(ticket ?? ""));
  if (!portalId) return res.status(401).json({ error: "This upload link has expired. Close this window and try again." });
  if (!Array.isArray(files) || files.length === 0) return res.status(400).json({ error: "No files were sent." });
  if (files.length > 12) return res.status(400).json({ error: "Please upload at most 12 photos at a time." });

  try {
    const db = makeDB(createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as any);
    const token = await withToken({
      getDealer: (x) => db.getDealer(x),
      setTokens: (x, t) => db.setTokens(x, t),
      refresh: (rt) => refresh(oauthCfg(), rt),
    }, portalId);

    const urls: string[] = [];
    const failed: string[] = [];
    for (const f of files) {
      try {
        const bytes = Buffer.from(String(f?.data ?? ""), "base64");
        urls.push(await uploadImage(token, { name: String(f?.name ?? "photo.jpg"), type: String(f?.type ?? ""), bytes }));
      } catch (e: any) {
        // One bad image must not discard the others the dealer just waited to upload.
        failed.push(`${f?.name ?? "file"}: ${e?.message ?? e}`);
      }
    }

    if (urls.length) await db.appendUploadResults(String(ticket), portalId, urls);
    return res.status(200).json({ urls, failed });
  } catch (e: any) {
    console.error("upload failed", portalId, e?.message ?? e);
    return res.status(500).json({ error: "Upload failed. Please try again." });
  }
}
