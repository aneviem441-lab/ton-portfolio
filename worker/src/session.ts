import { base64UrlToBytes, bytesToBase64Url, hmacSha256, timingSafeEqual, utf8 } from './bytes.ts';

export interface SessionClaims {
  wallet: string;
  userId: number;
  exp: number;
}

const SESSION_TTL_SEC = 15 * 60;

export async function issueSession(secret: string, wallet: string, userId: number, nowMs: number): Promise<{ token: string; expiresAt: number }> {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SEC;
  const payload = bytesToBase64Url(utf8(JSON.stringify({ wallet, userId, exp })));
  const sig = bytesToBase64Url(await hmacSha256(secret, payload));
  return { token: payload + '.' + sig, expiresAt: exp };
}

export async function readSession(secret: string, token: string, nowMs: number): Promise<SessionClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = await hmacSha256(secret, payload);
  let given: Uint8Array;
  try {
    given = base64UrlToBytes(sig);
  } catch {
    return null;
  }
  if (!timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as SessionClaims;
    if (!claims || typeof claims.wallet !== 'string' || typeof claims.userId !== 'number' || typeof claims.exp !== 'number') {
      return null;
    }
    if (claims.exp * 1000 <= nowMs) return null;
    return claims;
  } catch {
    return null;
  }
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization') || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}
