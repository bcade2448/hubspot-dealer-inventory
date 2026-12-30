import { createClient } from "@supabase/supabase-js";
import { makeDB } from "../../lib/dealers.js";

export default async function handler(req: any, res: any) {
  const bySync = !!process.env.SYNC_SECRET && req.headers["x-sync-secret"] === process.env.SYNC_SECRET;
  const byCron = !!process.env.CRON_SECRET && req.headers["authorization"] === `Bearer ${process.env.CRON_SECRET}`;
  if (!bySync && !byCron) return res.status(401).send("unauthorized");
  const db = makeDB(createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as any);
  const dealers = await db.listActiveDealers();
  const base = process.env.SELF_URL ?? "";
  const results = await Promise.allSettled(
    dealers.map((d) => fetch(`${base}/api/sync/${d.portalId}`, { method: "POST", headers: { "x-sync-secret": process.env.SYNC_SECRET! } })),
  );
  const failed = results.filter((r) => r.status === "rejected" || (r.status === "fulfilled" && !r.value.ok)).length;
  res.status(200).json({ dispatched: dealers.length, failed });
}
