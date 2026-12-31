import { Address } from '@ton/core';
import { signVerify } from '@ton/crypto';
import {
  base64ToBytes,
  bytesToBase64Url,
  bytesToHex,
  concatBytes,
  hmacSha256,
  sha256,
  timingSafeEqual,
  utf8
} from './bytes.ts';
import type { Runtime } from './env.ts';
import { addressFromStateInit } from './wallets.ts';

const PROOF_PREFIX = utf8('ton-proof-item-v2/');
const CONNECT_PREFIX = utf8('ton-connect');
const PROOF_TTL_SEC = 10 * 60;
const PAYLOAD_TTL_SEC = 5 * 60;
const ALLOWED_DOMAINS = new Set(['tonportfolio.app', 'aneviem441-lab.github.io']);

export interface TonProofInput {
  address: string;
  network: string;
  public_key?: string;
  proof: {
    timestamp: number | string;
    domain: { lengthBytes: number; value: string };
    signature: string;
    payload: string;
    state_init: string;
  };
}

export async function issuePayload(secret: string, nowMs: number): Promise<string> {
  const nonce = new Uint8Array(16);
  crypto.getRandomValues(nonce);
  const exp = Math.floor(nowMs / 1000) + PAYLOAD_TTL_SEC;
  const body = bytesToBase64Url(nonce) + '.' + String(exp);
  const sig = bytesToBase64Url(await hmacSha256(secret, body)).slice(0, 22);
  const payload = body + '.' + sig;
  if (utf8(payload).byteLength > 128) throw new Error('payload too long');
  return payload;
}

export async function consumePayload(secret: string, payload: string, nowMs: number, runtime: Runtime): Promise<boolean> {
  const parts = payload.split('.');
  if (parts.length !== 3) return false;
  const [nonce, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp * 1000 < nowMs) return false;
  const body = nonce + '.' + expRaw;
  const expected = bytesToBase64Url(await hmacSha256(secret, body)).slice(0, 22);
  if (!timingSafeEqual(utf8(expected), utf8(sig))) return false;
  pruneUsed(runtime, nowMs);
  if (runtime.usedPayloads.has(payload)) return false;
  runtime.usedPayloads.set(payload, exp * 1000);
  return true;
}

function pruneUsed(runtime: Runtime, nowMs: number) {
  for (const [key, exp] of runtime.usedPayloads) {
    if (exp < nowMs) runtime.usedPayloads.delete(key);
  }
}

export async function verifyTonProof(
  input: TonProofInput,
  nowMs: number
): Promise<{ wallet: string; publicKey: string }> {
  if (input.network !== '-239' && input.network !== '-3') {
    throw new Error('unsupported network');
  }
  const timestamp = Number(input.proof.timestamp);
  if (!Number.isFinite(timestamp)) throw new Error('invalid timestamp');
  const nowSec = Math.floor(nowMs / 1000);
  if (Math.abs(nowSec - timestamp) > PROOF_TTL_SEC) throw new Error('proof expired');

  const domain = String((input.proof.domain && input.proof.domain.value) || '');
  if (!ALLOWED_DOMAINS.has(domain)) throw new Error('invalid domain');
  const domainBytes = utf8(domain);
  if (input.proof.domain.lengthBytes !== domainBytes.byteLength) {
    throw new Error('invalid domain length');
  }

  const wanted = Address.parse(input.address);
  const { publicKey } = addressFromStateInit(wanted, input.proof.state_init);
  if (input.public_key) {
    if (!/^[0-9a-fA-F]{64}$/.test(input.public_key)) throw new Error('invalid public key');
    if (bytesToHex(publicKey) !== input.public_key.toLowerCase()) {
      throw new Error('public key mismatch');
    }
  }

  const workchain = new Uint8Array(4);
  new DataView(workchain.buffer).setInt32(0, wanted.workChain, false);
  const ts = new Uint8Array(8);
  new DataView(ts.buffer).setBigUint64(0, BigInt(timestamp), true);
  const domainLen = new Uint8Array(4);
  new DataView(domainLen.buffer).setUint32(0, domainBytes.byteLength, true);

  const message = concatBytes([
    PROOF_PREFIX,
    workchain,
    new Uint8Array(wanted.hash),
    domainLen,
    domainBytes,
    ts,
    utf8(input.proof.payload)
  ]);
  const msgHash = await sha256(message);
  const full = concatBytes([
    new Uint8Array([0xff, 0xff]),
    CONNECT_PREFIX,
    msgHash
  ]);
  const digest = await sha256(full);
  const signature = base64ToBytes(input.proof.signature);
  const ok = signVerify(Buffer.from(digest), Buffer.from(signature), Buffer.from(publicKey));
  if (!ok) throw new Error('invalid signature');
  return { wallet: wanted.toRawString().toLowerCase(), publicKey: bytesToHex(publicKey) };
}

export function normalizeAddress(address: string): string {
  return Address.parse(address).toRawString().toLowerCase();
}
