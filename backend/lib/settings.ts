import type { DB } from "./dealers.js";

export async function getSettings(db: DB, portalId: number) {
  const dealer = await db.getDealer(portalId);
  if (!dealer) return null;
  const lastSync = await db.getLastSyncRun(portalId);
  return {
    feedUrl: dealer.feedUrl,
    feedFormat: dealer.feedFormat,
    status: dealer.status,
    cmsPageId: dealer.cmsPageId,
    pagePublished: dealer.pagePublished,
    // Whether a credential is stored — never the credential itself.
    hasFeedAuth: Boolean(dealer.feedAuth),
    feedAuthUsername: dealer.feedAuth?.username ?? null,
    lastSync,
  };
}

export async function saveSettings(db: DB, portalId: number, input: { feedUrl: string; feedFormat: string }): Promise<void> {
  await db.setFeed(portalId, input.feedUrl, input.feedFormat);
  await db.setStatus(portalId, "active");
}

export interface RefreshThemeDeps {
  getDealer(p: number): Promise<{ algoliaIndex: string | null; leadFormId: string | null } | null>;
  getToken(p: number): Promise<string>;
  pushTheme(token: string, indexName: string, leadFormId: string | null, portalId: number): Promise<void>;
  ensureLeadForm(token: string): Promise<string>;
  ensureIndexSettings(indexName: string): Promise<void>;
  setLeadFormId(p: number, id: string): Promise<void>;
}

/**
 * Re-push the page template. Provisioning pushes it once, at install, so a dealer who
 * installed before a template fix would never receive it — there is no other channel for
 * shipping page changes to an existing install. Save & sync is the natural carrier.
 *
 * Returns whether it succeeded; a failure here must not fail the sync the dealer asked for.
 */
export async function refreshDealerTheme(deps: RefreshThemeDeps, portalId: number): Promise<boolean> {
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.algoliaIndex) return false;
  const token = await deps.getToken(portalId);

  // Installs predating lead capture have no form; create it here so they pick it up too.
  let leadFormId = dealer.leadFormId;
  if (!leadFormId) {
    try {
      leadFormId = await deps.ensureLeadForm(token);
      await deps.setLeadFormId(portalId, leadFormId);
    } catch (e) {
      console.error("lead form provisioning failed", portalId, (e as any)?.message ?? e);
    }
  }
  // Reapplied on every save: this is the only channel that reaches an index configured
  // before these settings existed, and Algolia accepts the same settings idempotently.
  try {
    await deps.ensureIndexSettings(dealer.algoliaIndex);
  } catch (e) {
    console.error("index settings failed", portalId, (e as any)?.message ?? e);
  }

  await deps.pushTheme(token, dealer.algoliaIndex, leadFormId, portalId);
  return true;
}

export interface PublishDeps {
  getDealer(p: number): Promise<{ cmsPageId: string | null } | null>;
  getToken(p: number): Promise<string>;
  publishPage(token: string, pageId: string, now: string): Promise<string>;
  setPagePublished(p: number, published: boolean): Promise<void>;
  now: () => string;
}

export async function publishInventoryPage(deps: PublishDeps, portalId: number): Promise<{ url: string }> {
  const dealer = await deps.getDealer(portalId);
  if (!dealer?.cmsPageId) throw new Error("no inventory page to publish");
  const token = await deps.getToken(portalId);
  const url = await deps.publishPage(token, dealer.cmsPageId, deps.now());
  await deps.setPagePublished(portalId, true);
  return { url };
}
