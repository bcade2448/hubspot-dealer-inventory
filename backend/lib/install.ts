import type { TokenSet } from "./oauth.js";

export interface InstallDeps {
  exchange: (code: string) => Promise<TokenSet>;
  portalIdFromToken: (accessToken: string) => Promise<number>;
  db: {
    upsertDealer(p: number, t: TokenSet): Promise<void>;
    getDealer(p: number): Promise<{ hubdbTableId: string | null; algoliaIndex: string | null; cmsPageId: string | null; leadFormId: string | null } | null>;
    setHubdbTableId(p: number, id: string): Promise<void>;
    setAlgoliaIndex(p: number, name: string): Promise<void>;
    setLeadFormId(p: number, id: string): Promise<void>;
    setCmsPage(p: number, pageId: string): Promise<void>;
    setStatus(p: number, s: string): Promise<void>;
  };
  provisionTable: (accessToken: string) => Promise<string>;
  pushTheme: (accessToken: string, indexName: string, leadFormId: string | null, portalId: number) => Promise<void>;
  ensureLeadForm: (accessToken: string) => Promise<string>;
  ensureIndexSettings: (indexName: string) => Promise<void>;
  createPage: (accessToken: string, tableId: string) => Promise<string>;
}

export async function handleInstall(deps: InstallDeps, code: string): Promise<number> {
  const tokens = await deps.exchange(code);
  const portalId = await deps.portalIdFromToken(tokens.accessToken);
  await deps.db.upsertDealer(portalId, tokens);
  try {
    const existing = await deps.db.getDealer(portalId);
    let tableId = existing?.hubdbTableId ?? null;
    if (!tableId) {
      tableId = await deps.provisionTable(tokens.accessToken);
      await deps.db.setHubdbTableId(portalId, tableId);
    }
    // The published page is compiled with this dealer's index baked in, so the name must be
    // settled before the theme is pushed — a page built against the wrong index shows another
    // portal's inventory.
    const indexName = existing?.algoliaIndex ?? `inventory_${portalId}`;
    if (!existing?.algoliaIndex) {
      await deps.db.setAlgoliaIndex(portalId, indexName);
    }
    // Without faceting the filter sidebar silently returns nothing, and a sync still looks
    // healthy — so this is applied before any records land rather than left to chance.
    try {
      await deps.ensureIndexSettings(indexName);
    } catch (e) {
      console.error("index settings failed", portalId, (e as any)?.message ?? e);
    }
    // Create the inquiry form before the theme, since the page is compiled with its id.
    let leadFormId = existing?.leadFormId ?? null;
    if (!leadFormId) {
      try {
        leadFormId = await deps.ensureLeadForm(tokens.accessToken);
        await deps.db.setLeadFormId(portalId, leadFormId);
      } catch (e) {
        // A missing form costs the dealer lead capture, not their inventory site. Carry on.
        console.error("lead form provisioning failed", portalId, (e as any)?.message ?? e);
      }
    }
    if (!existing?.cmsPageId) {
      await deps.pushTheme(tokens.accessToken, indexName, leadFormId, portalId);
      const pageId = await deps.createPage(tokens.accessToken, tableId);
      await deps.db.setCmsPage(portalId, pageId);
    }
    await deps.db.setStatus(portalId, "active");
  } catch (e) {
    await deps.db.setStatus(portalId, "error");
    throw e;
  }
  return portalId;
}
