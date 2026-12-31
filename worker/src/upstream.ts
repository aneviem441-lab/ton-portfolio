import type { Env, Runtime } from './env.ts';
import { decodeProfile, encodeProfile, walletEmail, type ProfileRecord } from './profile.ts';

interface UserRow {
  id: number;
  email: string;
  name: string;
  created_at: string;
  updated_at: string | null;
}

function usersHeaders(env: Env): HeadersInit {
  return {
    Authorization: 'Bearer ' + env.USERS_API_KEY,
    Accept: 'application/json'
  };
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { error: text };
  }
}

export async function findUserByEmail(env: Env, runtime: Runtime, email: string): Promise<UserRow | null> {
  let offset = 0;
  for (let page = 0; page < 50; page++) {
    const url = env.USERS_API_ORIGIN.replace(/\/$/, '') + '/users?limit=100&offset=' + offset;
    const res = await runtime.fetch(url, { headers: usersHeaders(env) });
    const body = await readJson(res);
    if (!res.ok) throw new Error(String(body.error || ('Users API ' + res.status)));
    const rows = Array.isArray(body.data) ? body.data as UserRow[] : [];
    const found = rows.find((row) => row && row.email === email);
    if (found) return found;
    const pagination = body.pagination as { total?: number } | undefined;
    offset += rows.length;
    if (!rows.length || (pagination && typeof pagination.total === 'number' && offset >= pagination.total)) {
      return null;
    }
  }
  return null;
}

export async function getUser(env: Env, runtime: Runtime, id: number): Promise<UserRow | null> {
  const url = env.USERS_API_ORIGIN.replace(/\/$/, '') + '/users/' + id;
  const res = await runtime.fetch(url, { headers: usersHeaders(env) });
  if (res.status === 404) return null;
  const body = await readJson(res);
  if (!res.ok) throw new Error(String(body.error || ('Users API ' + res.status)));
  return (body.data as UserRow) || null;
}

export async function createUser(env: Env, runtime: Runtime, email: string, name: string): Promise<UserRow> {
  const url = env.USERS_API_ORIGIN.replace(/\/$/, '') + '/users';
  const res = await runtime.fetch(url, {
    method: 'POST',
    headers: { ...usersHeaders(env), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name })
  });
  const body = await readJson(res);
  if (res.status === 409) {
    const existing = await findUserByEmail(env, runtime, email);
    if (existing) return existing;
  }
  if (!res.ok) throw new Error(String(body.error || ('Users API ' + res.status)));
  return body.data as UserRow;
}

export async function updateUser(env: Env, runtime: Runtime, id: number, email: string, name: string): Promise<UserRow> {
  const url = env.USERS_API_ORIGIN.replace(/\/$/, '') + '/users/' + id;
  const res = await runtime.fetch(url, {
    method: 'PATCH',
    headers: { ...usersHeaders(env), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, name })
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(String(body.error || ('Users API ' + res.status)));
  return body.data as UserRow;
}

export async function getOrCreateProfile(env: Env, runtime: Runtime, wallet: string): Promise<{ user: UserRow; profile: ProfileRecord }> {
  const email = walletEmail(wallet);
  let user = await findUserByEmail(env, runtime, email);
  if (!user) {
    const profile: ProfileRecord = {
      displayName: '',
      currency: 'eur',
      language: 'en',
      avatarKey: ''
    };
    user = await createUser(env, runtime, email, encodeProfile({
      ...profile,
      displayName: decodeProfile('', wallet).displayName
    }));
  }
  return { user, profile: decodeProfile(user.name, wallet) };
}

export async function saveProfile(env: Env, runtime: Runtime, user: UserRow, wallet: string, profile: ProfileRecord): Promise<ProfileRecord> {
  const updated = await updateUser(env, runtime, user.id, user.email, encodeProfile(profile));
  return decodeProfile(updated.name, wallet);
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export function detectImageType(data: Uint8Array): string | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...data.subarray(start, end));
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => data[i] === v)) return 'image/png';
  if (data.length >= 6 && ['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (data.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (data.length >= 16 && ascii(4, 8) === 'ftyp') {
    const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
    const end = Math.min(data.length, size >= 16 ? size : 16, 256);
    const brands = [ascii(8, 12)];
    for (let i = 16; i + 4 <= end; i += 4) brands.push(ascii(i, i + 4));
    if (brands.includes('avif') || brands.includes('avis')) return 'image/avif';
  }
  return null;
}

export async function readImageBytes(request: Request): Promise<{ bytes: Uint8Array; type: string }> {
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  let bytes: Uint8Array;
  let declared = contentType;
  if (contentType === 'multipart/form-data') {
    const form = await request.formData();
    const files: File[] = [];
    for (const value of form.values()) {
      if (typeof value !== 'string') files.push(value);
    }
    if (files.length !== 1) throw Object.assign(new Error('Upload must contain exactly one image file'), { status: 400 });
    const file = files[0];
    declared = (file.type || '').toLowerCase();
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (!bytes.byteLength) throw Object.assign(new Error('Image is empty'), { status: 400 });
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw Object.assign(new Error('Image exceeds the 10 MB limit'), { status: 413 });
  const detected = detectImageType(bytes);
  if (!detected || !IMAGE_TYPES.has(detected)) {
    throw Object.assign(new Error('Unsupported image type'), { status: 415 });
  }
  if (declared && IMAGE_TYPES.has(declared) && declared !== detected) {
    throw Object.assign(new Error('Image content does not match the declared content type'), { status: 415 });
  }
  return { bytes, type: detected };
}

export async function uploadAvatar(env: Env, runtime: Runtime, bytes: Uint8Array, type: string): Promise<string> {
  const url = env.IMAGES_API_ORIGIN.replace(/\/$/, '') + '/upload';
  const res = await runtime.fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.IMAGES_API_KEY,
      'Content-Type': type
    },
    body: bytes
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(String(body.error || ('Images API ' + res.status)));
  const key = String(body.key || '');
  if (!key) throw new Error('Images API did not return a key');
  return key;
}

export async function deleteAvatar(env: Env, runtime: Runtime, key: string): Promise<void> {
  if (!key) return;
  const url = env.IMAGES_API_ORIGIN.replace(/\/$/, '') + '/images/' + encodeURIComponent(key);
  const res = await runtime.fetch(url, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + env.IMAGES_API_KEY }
  });
  if (res.status === 404) return;
  if (!res.ok) {
    const body = await readJson(res);
    throw new Error(String(body.error || ('Images API ' + res.status)));
  }
}
