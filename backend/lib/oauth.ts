export type Http = typeof fetch;
export interface OAuthConfig { clientId: string; clientSecret: string; redirectUri: string; http?: Http; }
export interface TokenSet { accessToken: string; refreshToken: string; expiresAt: string; }

const URL = "https://api.hubapi.com/oauth/v1/token";

async function post(cfg: OAuthConfig, params: Record<string, string>): Promise<TokenSet> {
  const http = cfg.http ?? fetch;
  const body = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, ...params });
  const res = await http(URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`HubSpot token failed: ${res.status}`);
    if (/invalid_grant|BAD_REFRESH_TOKEN|EXPIRED_AUTHORIZATION|BAD_AUTHORIZATION/i.test(text)) (err as any).code = "invalid_grant";
    throw err;
  }
  const j: any = await res.json();
  if (typeof j.access_token !== "string" || typeof j.refresh_token !== "string" || typeof j.expires_in !== "number") {
    throw new Error("HubSpot token response malformed");
  }
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: new Date(Date.now() + j.expires_in * 1000).toISOString() };
}

export function exchangeCode(cfg: OAuthConfig, code: string): Promise<TokenSet> {
  return post(cfg, { grant_type: "authorization_code", code });
}
export function refresh(cfg: OAuthConfig, refreshToken: string): Promise<TokenSet> {
  return post(cfg, { grant_type: "refresh_token", refresh_token: refreshToken });
}
