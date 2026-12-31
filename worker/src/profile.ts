export const CURRENCIES = ['eur', 'usd', 'czk', 'rub'] as const;
export const LANGUAGES = ['en', 'sk', 'ru'] as const;
export type Currency = typeof CURRENCIES[number];
export type Language = typeof LANGUAGES[number];

export interface ProfileRecord {
  displayName: string;
  currency: Currency;
  language: Language;
  avatarKey: string;
}

const AVATAR_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|avif)$/;
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

export function walletEmail(walletRaw: string): string {
  const raw = walletRaw.toLowerCase();
  const [wc, hash] = raw.split(':');
  return 'w' + wc + '.' + hash + '@users.tonportfolio.app';
}

export function defaultDisplayName(walletRaw: string): string {
  const hash = walletRaw.split(':')[1] || walletRaw;
  return hash.slice(0, 6) + '…' + hash.slice(-4);
}

export function encodeProfile(profile: ProfileRecord): string {
  const packed = JSON.stringify({
    n: profile.displayName,
    c: profile.currency,
    l: profile.language,
    a: profile.avatarKey || ''
  });
  if (packed.length > 120) {
    throw new Error('profile is too large to store');
  }
  return packed;
}

export function decodeProfile(name: string, walletRaw: string): ProfileRecord {
  try {
    const parsed = JSON.parse(name) as { n?: unknown; c?: unknown; l?: unknown; a?: unknown };
    if (parsed && typeof parsed === 'object' && typeof parsed.n === 'string') {
      return {
        displayName: sanitizeDisplayName(parsed.n) || defaultDisplayName(walletRaw),
        currency: isCurrency(parsed.c) ? parsed.c : 'eur',
        language: isLanguage(parsed.l) ? parsed.l : 'en',
        avatarKey: typeof parsed.a === 'string' && AVATAR_KEY_RE.test(parsed.a) ? parsed.a : ''
      };
    }
  } catch {
    // Older rows may store a plain display name.
  }
  return {
    displayName: sanitizeDisplayName(name) || defaultDisplayName(walletRaw),
    currency: 'eur',
    language: 'en',
    avatarKey: ''
  };
}

export function sanitizeDisplayName(value: string): string {
  const name = String(value || '').trim();
  if (!name || name.length > 40 || CONTROL_CHAR_RE.test(name)) return '';
  return name;
}

export function isCurrency(value: unknown): value is Currency {
  return typeof value === 'string' && (CURRENCIES as readonly string[]).includes(value);
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

export function isAvatarKey(value: string): boolean {
  return AVATAR_KEY_RE.test(value);
}

export function avatarUrl(publicOrigin: string, key: string): string | null {
  if (!key) return null;
  const origin = publicOrigin.replace(/\/$/, '');
  return origin + '/images/' + key + '?w=128&h=128&fit=cover&format=webp';
}
