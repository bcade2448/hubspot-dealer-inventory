import { encrypt, decrypt } from "./crypto.js";

export interface DealerTokens { accessToken: string; refreshToken: string; expiresAt: string; }
export interface SupabaseLike {
  from(t: string): {
    upsert(row: any): Promise<{ error: any }>;
    update(row: any): { eq(k: string, v: any): Promise<{ error: any }> };
    select(cols: string): {
      eq(k: string, v: any): Promise<{ data: any; error: any }> & {
        eq(k: string, v: any): Promise<{ data: any; error: any }> & { maybeSingle(): Promise<{ data: any; error: any }> };
        maybeSingle(): Promise<{ data: any; error: any }>;
        order(col: string, opts: any): { limit(n: number): { maybeSingle(): Promise<{ data: any; error: any }> } };
      };
      maybeSingle(): Promise<{ data: any; error: any }>;
      order(col: string, opts: any): { limit(n: number): { maybeSingle(): Promise<{ data: any; error: any }> } };
      then(r: any): any
    };
    insert(row: any): Promise<{ error: any }>;
    delete(): { eq(k: string, v: any): Promise<{ error: any }> };
  };
}
export interface DB {
  upsertDealer(portalId: number, t: DealerTokens): Promise<void>;
  getDealer(portalId: number): Promise<{ tokens: DealerTokens; feedUrl: string | null; feedFormat: string; hubdbTableId: string | null; algoliaIndex: string | null; status: string; cmsPageId: string | null; pagePublished: boolean; leadFormId: string | null; feedAuth: { username: string; password: string } | null } | null>;
  setTokens(portalId: number, t: DealerTokens): Promise<void>;
  setStatus(portalId: number, status: string): Promise<void>;
  setHubdbTableId(portalId: number, id: string): Promise<void>;
  setAlgoliaIndex(portalId: number, name: string): Promise<void>;
  setLeadFormId(portalId: number, id: string): Promise<void>;
  appendUploadResults(ticket: string, portalId: number, urls: string[]): Promise<void>;
  takeUploadResults(ticket: string, portalId: number): Promise<string[]>;
  setCmsPage(portalId: number, pageId: string): Promise<void>;
  setPagePublished(portalId: number, published: boolean): Promise<void>;
  setFeed(portalId: number, url: string, format: string): Promise<void>;
  setFeedAuth(portalId: number, auth: { username: string; password: string } | null): Promise<void>;
  setLastSync(portalId: number): Promise<void>;
  getLastSyncRun(portalId: number): Promise<{ counts: object | null; finishedAt: string | null; error: string | null } | null>;
  listActiveDealers(): Promise<Array<{ portalId: number; feedUrl: string | null; feedFormat: string; hubdbTableId: string | null; algoliaIndex: string | null }>>;
  insertSyncRun(portalId: number, result: { counts?: object; error?: string }): Promise<void>;
}

function encTokens(t: DealerTokens) {
  return { access_token: encrypt(t.accessToken), refresh_token: encrypt(t.refreshToken), token_expires_at: t.expiresAt };
}

/**
 * A feed credential that will not decrypt must not take the whole dealer down: the sync can
 * still run unauthenticated and fail with a readable 401 from the feed host, which is a far
 * better signal than the settings panel refusing to load at all.
 */
function readFeedAuth(blob: unknown): { username: string; password: string } | null {
  if (!blob) return null;
  try {
    const parsed = JSON.parse(decrypt(String(blob)));
    return parsed?.username ? { username: String(parsed.username), password: String(parsed.password ?? "") } : null;
  } catch {
    return null;
  }
}
function must(error: any) { if (error) throw new Error(String(error.message ?? error)); }

export function makeDB(client: SupabaseLike): DB {
  return {
    async upsertDealer(portalId, t) {
      must((await client.from("dealers").upsert({ portal_id: portalId, status: "installing", ...encTokens(t) })).error);
    },
    async setTokens(portalId, t) {
      must(await client.from("dealers").update(encTokens(t)).eq("portal_id", portalId).then((r) => r.error));
    },
    async setStatus(portalId, status) {
      must(await client.from("dealers").update({ status }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setHubdbTableId(portalId, id) {
      must(await client.from("dealers").update({ hubdb_table_id: id }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setAlgoliaIndex(portalId, name) {
      must(await client.from("dealers").update({ algolia_index: name }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setFeedAuth(portalId, auth) {
      const blob = auth && auth.username ? encrypt(JSON.stringify(auth)) : null;
      must(await client.from("dealers").update({ feed_auth: blob }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setLeadFormId(portalId, id) {
      must(await client.from("dealers").update({ lead_form_id: id }).eq("portal_id", portalId).then((r) => r.error));
    },
    async appendUploadResults(ticket, portalId, urls) {
      // Several uploads can happen in one modal session, so results accumulate per ticket.
      const { data } = await client.from("upload_results").select("urls").eq("ticket", ticket).maybeSingle();
      const merged = [...((data?.urls as string[]) ?? []), ...urls];
      must((await client.from("upload_results").upsert({ ticket, portal_id: portalId, urls: merged })).error);
    },
    async takeUploadResults(ticket, portalId) {
      // Scoped by portal as well as ticket: the ticket is already signed, but a row must never
      // be readable by a portal it was not minted for.
      const { data, error } = await client.from("upload_results").select("urls")
        .eq("ticket", ticket).eq("portal_id", portalId).maybeSingle();
      must(error);
      const urls = (data?.urls as string[]) ?? [];
      if (urls.length) must((await client.from("upload_results").delete().eq("ticket", ticket)).error);
      return urls;
    },
    async setCmsPage(portalId, pageId) {
      must(await client.from("dealers").update({ cms_page_id: pageId }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setPagePublished(portalId, published) {
      must(await client.from("dealers").update({ page_published: published }).eq("portal_id", portalId).then((r) => r.error));
    },
    async getDealer(portalId) {
      const { data, error } = await client.from("dealers").select("*").eq("portal_id", portalId).maybeSingle();
      must(error);
      if (!data) return null;
      return {
        tokens: { accessToken: decrypt(data.access_token), refreshToken: decrypt(data.refresh_token), expiresAt: data.token_expires_at },
        feedUrl: data.feed_url ?? null,
        feedFormat: data.feed_format ?? "csv",
        hubdbTableId: data.hubdb_table_id ?? null,
        algoliaIndex: data.algolia_index ?? null,
        leadFormId: data.lead_form_id ?? null,
        feedAuth: readFeedAuth(data.feed_auth),
        status: data.status ?? "installing",
        cmsPageId: data.cms_page_id ?? null,
        pagePublished: data.page_published ?? false,
      };
    },
    async listActiveDealers() {
      const { data, error } = await client.from("dealers").select("portal_id, feed_url, feed_format, hubdb_table_id, algolia_index").eq("status", "active");
      must(error);
      return (data ?? []).map((r: any) => ({ portalId: Number(r.portal_id), feedUrl: r.feed_url ?? null, feedFormat: r.feed_format ?? "csv", hubdbTableId: r.hubdb_table_id ?? null, algoliaIndex: r.algolia_index ?? null }));
    },
    async setFeed(portalId, url, format) {
      must(await client.from("dealers").update({ feed_url: url, feed_format: format }).eq("portal_id", portalId).then((r) => r.error));
    },
    async setLastSync(portalId) {
      must(await client.from("dealers").update({ last_sync_at: new Date().toISOString() }).eq("portal_id", portalId).then((r) => r.error));
    },
    async getLastSyncRun(portalId) {
      const { data, error } = await client.from("sync_runs").select("counts, finished_at, error")
        .eq("portal_id", portalId).order("started_at", { ascending: false }).limit(1).maybeSingle();
      must(error);
      if (!data) return null;
      return { counts: data.counts ?? null, finishedAt: data.finished_at ?? null, error: data.error ?? null };
    },
    async insertSyncRun(portalId, result) {
      must((await client.from("sync_runs").insert({ portal_id: portalId, counts: result.counts ?? null, error: result.error ?? null, finished_at: new Date().toISOString() })).error);
    },
  };
}
