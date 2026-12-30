export interface TokenSet { accessToken: string; refreshToken: string; expiresAt: string; }
export interface TokenDeps {
  getDealer(p: number): Promise<{ tokens: TokenSet } | null>;
  setTokens(p: number, t: TokenSet): Promise<void>;
  refresh(refreshToken: string): Promise<TokenSet>;
  now?: () => number;
}

export async function withToken(deps: TokenDeps, portalId: number, skewMs = 120_000): Promise<string> {
  const d = await deps.getDealer(portalId);
  if (!d) throw new Error(`dealer ${portalId} not found`);
  const now = (deps.now ?? Date.now)();
  if (Date.parse(d.tokens.expiresAt) - now > skewMs) return d.tokens.accessToken;
  const fresh = await deps.refresh(d.tokens.refreshToken);
  await deps.setTokens(portalId, fresh);
  return fresh.accessToken;
}
