import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Address, beginCell, storeStateInit } from '@ton/core';
import { keyPairFromSeed, sha256, sign } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { handleRequest } from '../worker/src/index.ts';
import { issuePayload, verifyTonProof } from '../worker/src/ton-proof.ts';
import { defaultRuntime } from '../worker/src/env.ts';

const SECRET = 'test-session-secret-value';
const ENV = {
  USERS_API_KEY: 'users-test-key',
  IMAGES_API_KEY: 'images-test-key',
  SESSION_SECRET: SECRET,
  USERS_API_ORIGIN: 'https://users-api.timworks.workers.dev',
  IMAGES_API_ORIGIN: 'https://images-api.timworks.workers.dev',
  IMAGES_PUBLIC_ORIGIN: 'https://images.tonportfolio.app',
  PROOF_DOMAIN: 'tonportfolio.app'
};

function utf8(value) {
  return new TextEncoder().encode(value);
}

function concat(parts) {
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

async function makeProof({ domain = 'tonportfolio.app', payload, timestamp, keyPair, wallet }) {
  const stateInit = wallet.init;
  const stateCell = beginCell().store(storeStateInit(stateInit)).endCell();
  const address = wallet.address;
  const ts = timestamp ?? Math.floor(Date.now() / 1000);
  const domainBytes = utf8(domain);
  const wc = new Uint8Array(4);
  new DataView(wc.buffer).setInt32(0, address.workChain, false);
  const tsBuf = new Uint8Array(8);
  new DataView(tsBuf.buffer).setBigUint64(0, BigInt(ts), true);
  const dl = new Uint8Array(4);
  new DataView(dl.buffer).setUint32(0, domainBytes.byteLength, true);
  const message = concat([
    utf8('ton-proof-item-v2/'),
    wc,
    new Uint8Array(address.hash),
    dl,
    domainBytes,
    tsBuf,
    utf8(payload)
  ]);
  const msgHash = await sha256(Buffer.from(message));
  const full = concat([
    new Uint8Array([0xff, 0xff]),
    utf8('ton-connect'),
    new Uint8Array(msgHash)
  ]);
  const digest = await sha256(Buffer.from(full));
  const signature = sign(Buffer.from(digest), keyPair.secretKey);
  return {
    address: address.toRawString(),
    network: '-239',
    public_key: keyPair.publicKey.toString('hex'),
    proof: {
      timestamp: ts,
      domain: { lengthBytes: domainBytes.byteLength, value: domain },
      signature: Buffer.from(signature).toString('base64'),
      payload,
      state_init: stateCell.toBoc().toString('base64')
    }
  };
}

function createUpstream() {
  const users = [];
  let nextId = 1;
  const images = new Map();
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = String(init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    const auth = headers.get('Authorization') || '';

    if (url.hostname === 'users-api.timworks.workers.dev') {
      if (auth !== 'Bearer users-test-key') {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      }
      if (method === 'GET' && url.pathname === '/users') {
        const limit = Number(url.searchParams.get('limit') || 20);
        const offset = Number(url.searchParams.get('offset') || 0);
        return Response.json({
          data: users.slice(offset, offset + limit),
          pagination: { limit, offset, total: users.length }
        });
      }
      if (method === 'POST' && url.pathname === '/users') {
        const body = JSON.parse(String(init.body || '{}'));
        if (users.some((u) => u.email === body.email)) {
          return Response.json({ error: 'A user with this email already exists' }, { status: 409 });
        }
        const row = { id: nextId++, email: body.email, name: body.name, created_at: 'now', updated_at: null };
        users.push(row);
        return Response.json({ data: row }, { status: 201 });
      }
      const match = url.pathname.match(/^\/users\/(\d+)$/);
      if (match) {
        const row = users.find((u) => u.id === Number(match[1]));
        if (!row) return Response.json({ error: 'User not found' }, { status: 404 });
        if (method === 'GET') return Response.json({ data: row });
        if (method === 'PATCH' || method === 'PUT') {
          const body = JSON.parse(String(init.body || '{}'));
          if (body.email) row.email = body.email;
          if (body.name) row.name = body.name;
          row.updated_at = 'now';
          return Response.json({ data: row });
        }
      }
      return Response.json({ error: 'Not found' }, { status: 404 });
    }

    if (url.hostname === 'images-api.timworks.workers.dev') {
      if (method === 'POST' && url.pathname === '/upload') {
        if (auth !== 'Bearer images-test-key') {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }
        const key = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp';
        images.set(key, true);
        return Response.json({ key, url: 'https://images-api.timworks.workers.dev/images/' + key }, { status: 201 });
      }
      const img = url.pathname.match(/^\/images\/(.+)$/);
      if (img && method === 'DELETE') {
        if (auth !== 'Bearer images-test-key') {
          return Response.json({ error: 'Unauthorized' }, { status: 401 });
        }
        images.delete(img[1]);
        return Response.json({ deleted: true, key: img[1] });
      }
    }

    return Response.json({ error: 'unexpected ' + url.href }, { status: 500 });
  };
  return { users, images, fetchImpl };
}

function request(path, init = {}) {
  return new Request('https://api.tonportfolio.app' + path, {
    ...init,
    headers: {
      Origin: 'https://tonportfolio.app',
      ...(init.headers || {})
    }
  });
}

describe('ton_proof verification', () => {
  it('accepts a fresh signature for tonportfolio.app', async () => {
    const keyPair = keyPairFromSeed(Buffer.alloc(32, 7));
    const wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
    const payload = await issuePayload(SECRET, Date.now());
    const proof = await makeProof({ payload, keyPair, wallet });
    const result = await verifyTonProof(proof, Date.now());
    assert.equal(result.wallet, wallet.address.toRawString().toLowerCase());
  });

  it('rejects a wrong domain, stale timestamp, and bad signature', async () => {
    const keyPair = keyPairFromSeed(Buffer.alloc(32, 8));
    const wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
    const payload = await issuePayload(SECRET, Date.now());

    await assert.rejects(
      () => makeProof({ domain: 'evil.example', payload, keyPair, wallet }).then((p) => verifyTonProof(p, Date.now())),
      /invalid domain/
    );
    await assert.rejects(
      () => makeProof({ payload, timestamp: Math.floor(Date.now() / 1000) - 3600, keyPair, wallet }).then((p) => verifyTonProof(p, Date.now())),
      /proof expired/
    );
    const bad = await makeProof({ payload, keyPair, wallet });
    bad.proof.signature = Buffer.alloc(64, 1).toString('base64');
    await assert.rejects(() => verifyTonProof(bad, Date.now()), /invalid signature/);
  });
});

describe('app worker handlers', () => {
  let runtime;
  let upstream;

  beforeEach(() => {
    upstream = createUpstream();
    runtime = defaultRuntime();
    runtime.fetch = upstream.fetchImpl;
  });

  it('creates a session and profile after a valid ton_proof', async () => {
    const keyPair = keyPairFromSeed(Buffer.alloc(32, 9));
    const wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
    const payloadRes = await handleRequest(request('/app/payload'), ENV, runtime);
    const { payload } = await payloadRes.json();
    const proof = await makeProof({ payload, keyPair, wallet });
    const sessionRes = await handleRequest(request('/app/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof)
    }), ENV, runtime);
    assert.equal(sessionRes.status, 200);
    const session = await sessionRes.json();
    assert.ok(session.token);
    assert.equal(session.profile.currency, 'eur');
    assert.equal(upstream.users.length, 1);

    const patchRes = await handleRequest(request('/app/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.token },
      body: JSON.stringify({ displayName: 'Jozef', currency: 'usd', language: 'sk' })
    }), ENV, runtime);
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.profile.displayName, 'Jozef');
    assert.equal(patched.profile.currency, 'usd');
    assert.equal(patched.profile.language, 'sk');
  });

  it('rejects a reused payload and a disallowed origin', async () => {
    const keyPair = keyPairFromSeed(Buffer.alloc(32, 10));
    const wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
    const payloadRes = await handleRequest(request('/app/payload'), ENV, runtime);
    const { payload } = await payloadRes.json();
    const proof = await makeProof({ payload, keyPair, wallet });
    const first = await handleRequest(request('/app/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof)
    }), ENV, runtime);
    assert.equal(first.status, 200);
    const second = await handleRequest(request('/app/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof)
    }), ENV, runtime);
    assert.equal(second.status, 401);

    const blocked = await handleRequest(new Request('https://api.tonportfolio.app/app/payload', {
      headers: { Origin: 'https://evil.example' }
    }), ENV, runtime);
    assert.equal(blocked.status, 403);
  });

  it('uploads and deletes an avatar through the images API', async () => {
    const keyPair = keyPairFromSeed(Buffer.alloc(32, 11));
    const wallet = WalletContractV5R1.create({ publicKey: keyPair.publicKey });
    const payloadRes = await handleRequest(request('/app/payload'), ENV, runtime);
    const { payload } = await payloadRes.json();
    const proof = await makeProof({ payload, keyPair, wallet });
    const sessionRes = await handleRequest(request('/app/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof)
    }), ENV, runtime);
    const session = await sessionRes.json();

    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
    const uploadRes = await handleRequest(request('/app/avatar', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'image/png' },
      body: png
    }), ENV, runtime);
    assert.equal(uploadRes.status, 200);
    const uploaded = await uploadRes.json();
    assert.match(uploaded.profile.avatarUrl, /w=128/);
    assert.match(uploaded.profile.avatarUrl, /format=webp/);

    const delRes = await handleRequest(request('/app/avatar', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + session.token }
    }), ENV, runtime);
    assert.equal(delRes.status, 200);
    const deleted = await delRes.json();
    assert.equal(deleted.profile.avatarUrl, null);
  });
});

void Address;
