import { corsHeaders, isAllowedBrowserOrigin } from './cors.ts';
import { defaultRuntime, type Env, type Runtime } from './env.ts';
import { avatarUrl, isCurrency, isLanguage, sanitizeDisplayName } from './profile.ts';
import { bearerToken, issueSession, readSession } from './session.ts';
import { consumePayload, issuePayload, verifyTonProof, type TonProofInput } from './ton-proof.ts';
import {
  deleteAvatar,
  getOrCreateProfile,
  getUser,
  readImageBytes,
  saveProfile,
  uploadAvatar
} from './upstream.ts';
import { walletEmail } from './profile.ts';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
};

function json(request: Request, status: number, body: unknown): Response {
  const headers = corsHeaders(request);
  for (const [key, value] of Object.entries(JSON_HEADERS)) headers.set(key, value);
  return new Response(JSON.stringify(body), { status, headers });
}

function rateLimit(runtime: Runtime, key: string, limit: number, windowMs: number): boolean {
  const now = runtime.now();
  const bucket = runtime.rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    runtime.rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}

async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 16_384) throw Object.assign(new Error('Request body too large'), { status: 413 });
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Malformed JSON body'), { status: 400 });
  }
}

function publicProfile(env: Env, wallet: string, userId: number, profile: { displayName: string; currency: string; language: string; avatarKey: string }) {
  return {
    wallet,
    userId,
    displayName: profile.displayName,
    currency: profile.currency,
    language: profile.language,
    avatarKey: profile.avatarKey || null,
    avatarUrl: avatarUrl(env.IMAGES_PUBLIC_ORIGIN, profile.avatarKey)
  };
}

async function requireSession(request: Request, env: Env, runtime: Runtime) {
  const token = bearerToken(request);
  if (!token) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  const claims = await readSession(env.SESSION_SECRET, token, runtime.now());
  if (!claims) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  return claims;
}

const isolateRuntime = defaultRuntime();

export async function handleRequest(request: Request, env: Env, runtime: Runtime = isolateRuntime): Promise<Response> {
  if (request.method === 'OPTIONS') {
    if (!isAllowedBrowserOrigin(request)) return json(request, 403, { error: 'Origin not allowed' });
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (!isAllowedBrowserOrigin(request)) {
    return json(request, 403, { error: 'Origin not allowed' });
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '') || '/';

  try {
    if (request.method === 'GET' && (path === '/health' || path === '/app/health')) {
      return json(request, 200, { ok: true, service: 'ton-portfolio-app' });
    }

    if (request.method === 'GET' && path === '/app/payload') {
      if (!rateLimit(runtime, 'payload:' + (request.headers.get('CF-Connecting-IP') || 'local'), 30, 60_000)) {
        return json(request, 429, { error: 'Too many requests' });
      }
      const payload = await issuePayload(env.SESSION_SECRET, runtime.now());
      return json(request, 200, { payload });
    }

    if (request.method === 'POST' && path === '/app/session') {
      const body = await readJsonBody(request) as TonProofInput;
      if (!body || typeof body !== 'object' || !body.proof) {
        return json(request, 400, { error: 'ton_proof is required' });
      }
      let verified;
      try {
        verified = await verifyTonProof(body, runtime.now());
      } catch (err) {
        const message = err instanceof Error ? err.message : 'invalid proof';
        throw Object.assign(new Error(message), { status: 401 });
      }
      if (!rateLimit(runtime, 'session:' + verified.wallet, 20, 60_000)) {
        return json(request, 429, { error: 'Too many requests' });
      }
      const payloadOk = await consumePayload(env.SESSION_SECRET, String(body.proof.payload || ''), runtime.now(), runtime);
      if (!payloadOk) return json(request, 401, { error: 'Invalid or reused payload' });
      const { user, profile } = await getOrCreateProfile(env, runtime, verified.wallet);
      const session = await issueSession(env.SESSION_SECRET, verified.wallet, user.id, runtime.now());
      return json(request, 200, {
        token: session.token,
        expiresAt: session.expiresAt,
        profile: publicProfile(env, verified.wallet, user.id, profile)
      });
    }

    if (path === '/app/profile' && (request.method === 'GET' || request.method === 'PATCH')) {
      const claims = await requireSession(request, env, runtime);
      if (!rateLimit(runtime, 'profile:' + claims.wallet, 60, 60_000)) {
        return json(request, 429, { error: 'Too many requests' });
      }
      const user = await getUser(env, runtime, claims.userId);
      if (!user || user.email !== walletEmail(claims.wallet)) {
        return json(request, 401, { error: 'Unauthorized' });
      }
      let profile = (await getOrCreateProfile(env, runtime, claims.wallet)).profile;
      if (request.method === 'PATCH') {
        const body = await readJsonBody(request) as Record<string, unknown>;
        if (body.displayName !== undefined) {
          const displayName = sanitizeDisplayName(String(body.displayName));
          if (!displayName) return json(request, 400, { error: 'displayName must be 1..40 characters' });
          profile = { ...profile, displayName };
        }
        if (body.currency !== undefined) {
          if (!isCurrency(body.currency)) return json(request, 400, { error: 'currency must be eur, usd, czk, or rub' });
          profile = { ...profile, currency: body.currency };
        }
        if (body.language !== undefined) {
          if (!isLanguage(body.language)) return json(request, 400, { error: 'language must be en, sk, or ru' });
          profile = { ...profile, language: body.language };
        }
        profile = await saveProfile(env, runtime, user, claims.wallet, profile);
      }
      return json(request, 200, { profile: publicProfile(env, claims.wallet, claims.userId, profile) });
    }

    if (path === '/app/avatar' && request.method === 'POST') {
      const claims = await requireSession(request, env, runtime);
      if (!rateLimit(runtime, 'avatar:' + claims.wallet, 10, 60_000)) {
        return json(request, 429, { error: 'Too many requests' });
      }
      const user = await getUser(env, runtime, claims.userId);
      if (!user || user.email !== walletEmail(claims.wallet)) {
        return json(request, 401, { error: 'Unauthorized' });
      }
      const image = await readImageBytes(request);
      const key = await uploadAvatar(env, runtime, image.bytes, image.type);
      const current = (await getOrCreateProfile(env, runtime, claims.wallet)).profile;
      const previous = current.avatarKey;
      const profile = await saveProfile(env, runtime, user, claims.wallet, { ...current, avatarKey: key });
      if (previous && previous !== key) {
        try { await deleteAvatar(env, runtime, previous); } catch { /* keep the new avatar even if cleanup fails */ }
      }
      return json(request, 200, { profile: publicProfile(env, claims.wallet, claims.userId, profile) });
    }

    if (path === '/app/avatar' && request.method === 'DELETE') {
      const claims = await requireSession(request, env, runtime);
      if (!rateLimit(runtime, 'avatar:' + claims.wallet, 10, 60_000)) {
        return json(request, 429, { error: 'Too many requests' });
      }
      const user = await getUser(env, runtime, claims.userId);
      if (!user || user.email !== walletEmail(claims.wallet)) {
        return json(request, 401, { error: 'Unauthorized' });
      }
      const current = (await getOrCreateProfile(env, runtime, claims.wallet)).profile;
      if (current.avatarKey) await deleteAvatar(env, runtime, current.avatarKey);
      const profile = await saveProfile(env, runtime, user, claims.wallet, { ...current, avatarKey: '' });
      return json(request, 200, { profile: publicProfile(env, claims.wallet, claims.userId, profile) });
    }

    return json(request, 404, { error: 'Not found' });
  } catch (err) {
    const status = typeof err === 'object' && err && 'status' in err ? Number((err as { status: number }).status) || 400 : 400;
    const message = err instanceof Error ? err.message : String(err);
    const safe = /unauthorized|proof|payload|domain|signature|timestamp|wallet|image|currency|language|displayName|origin|requests/i.test(message)
      ? message
      : 'Request failed';
    console.error(JSON.stringify({ event: 'app_error', path, error: message }));
    return json(request, status >= 400 && status < 600 ? status : 400, { error: safe === 'Request failed' && status === 401 ? 'Unauthorized' : safe });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env, isolateRuntime);
  }
} satisfies ExportedHandler<Env>;

