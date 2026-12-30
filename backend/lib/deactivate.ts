export interface DeactivateDeps {
  getDealer(p: number): Promise<{ algoliaIndex: string | null } | null>;
  setStatus(p: number, status: string): Promise<void>;
  deleteIndex(name: string): Promise<void>;
}

export async function deactivateDealer(deps: DeactivateDeps, portalId: number): Promise<void> {
  const dealer = await deps.getDealer(portalId);
  await deps.setStatus(portalId, "uninstalled");
  if (dealer?.algoliaIndex) await deps.deleteIndex(dealer.algoliaIndex);
}
