const ALLOWED_ORIGINS = new Set([
  'https://tonportfolio.app',
  'https://aneviem441-lab.github.io'
]);

export function corsOrigin(request: Request): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return null;
  return ALLOWED_ORIGINS.has(origin) ? origin : null;
}

export function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = corsOrigin(request);
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
    headers.set('Access-Control-Max-Age', '86400');
  }
  return headers;
}

export function isAllowedBrowserOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}
