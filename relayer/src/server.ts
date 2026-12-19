import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { Address, Cell, beginCell, internal, storeMessageRelaxed, toNano } from '@ton/core';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { SendMode, TonClient, WalletContractV5R1, internal as tonInternal } from '@ton/ton';

type Json = Record<string, unknown>;

const PORT = Number(process.env.PORT || 8787);
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'https://tonportfolio.app';
const TONAPI_BASE = (process.env.TONAPI_BASE || 'https://tonapi.io').replace(/\/$/, '');
const TONAPI_KEY = process.env.TONAPI_KEY || '';
const USDT_MASTER = process.env.USDT_MASTER || 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
const FEE_WALLET = process.env.GASLESS_FEE_WALLET || 'UQCELV4NjXEKds3t_JO0axEwfi58nq0GpVtfuXKj84qyIx0f';
const SERVICE_FEE = process.env.GASLESS_SERVICE_FEE_USDT || '0.25';
const DRY_RUN = String(process.env.RELAYER_DRY_RUN || '1') !== '0';
const MNEMONIC = (process.env.RELAYER_MNEMONIC || '').trim();

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': CORS_ORIGIN,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 200_000) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function tonapi(path: string, init?: RequestInit) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init && init.headers ? (init.headers as Record<string, string>) : {})
  };
  if (TONAPI_KEY) headers.Authorization = 'Bearer ' + TONAPI_KEY;
  const res = await fetch(TONAPI_BASE + path, { ...init, headers });
  const text = await res.text();
  let data: Json = {};
  try { data = text ? JSON.parse(text) as Json : {}; } catch { data = { error: text }; }
  if (!res.ok) throw new Error(String(data.error || ('TonAPI ' + res.status)));
  return data;
}

function parseUsdt(amount: string): bigint {
  const s = String(amount || '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('bad amount');
  const [i, f = ''] = s.split('.');
  if (f.length > 6) throw new Error('too many decimals');
  return BigInt(i) * 1_000_000n + BigInt((f + '000000').slice(0, 6));
}

function jettonMessageBoc(jettonWallet: Address, amount: bigint, destination: Address, response: Address) {
  const body = beginCell()
    .storeUint(0xf8a7ea5, 32)
    .storeUint(0, 64)
    .storeCoins(amount)
    .storeAddress(destination)
    .storeAddress(response)
    .storeBit(false)
    .storeCoins(1n)
    .storeBit(false)
    .endCell();
  return beginCell()
    .storeWritable(storeMessageRelaxed(internal({
      to: jettonWallet,
      bounce: true,
      value: toNano('0.05'),
      body
    })))
    .endCell()
    .toBoc()
    .toString('hex');
}

async function jettonWalletOf(owner: string): Promise<string> {
  const data = await tonapi(
    '/v2/blockchain/accounts/' + encodeURIComponent(USDT_MASTER) +
    '/methods/get_wallet_address?args=' + encodeURIComponent(owner)
  );
  const decoded = data.decoded as { jetton_wallet_address?: string } | undefined;
  if (!decoded || !decoded.jetton_wallet_address) throw new Error('could not resolve USDt wallet');
  return decoded.jetton_wallet_address;
}

async function estimateOne(walletAddress: string, publicKey: string, bocHex: string) {
  return tonapi('/v2/gasless/estimate/' + encodeURIComponent(USDT_MASTER), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wallet_address: walletAddress,
      wallet_public_key: publicKey,
      messages: [{ boc: bocHex }],
      throw_error_if_not_enough_jettons: false,
      return_emulation: false
    })
  });
}

async function handleEstimate(body: Json) {
  const walletAddress = String(body.walletAddress || '');
  const publicKey = String(body.walletPublicKey || '');
  const recipient = String(body.recipient || '');
  const amount = String(body.amount || '');
  if (!walletAddress || !publicKey || !recipient || !amount) {
    throw new Error('walletAddress, walletPublicKey, recipient and amount are required');
  }
  Address.parse(walletAddress);
  Address.parse(recipient);
  const units = parseUsdt(amount);
  if (units <= 0n) throw new Error('bad amount');

  const cfg = await tonapi('/v2/gasless/config');
  const relay = Address.parse(String(cfg.relay_address));
  const ownerJw = Address.parse(await jettonWalletOf(walletAddress));
  const transferBoc = jettonMessageBoc(ownerJw, units, Address.parse(recipient), relay);
  const feeBoc = jettonMessageBoc(ownerJw, parseUsdt(SERVICE_FEE), Address.parse(FEE_WALLET), relay);

  const transfer = await estimateOne(walletAddress, publicKey, transferBoc);
  const fee = await estimateOne(walletAddress, publicKey, feeBoc);

  return {
    mode: MNEMONIC ? 'w5-relayer' : 'tonapi-gasless',
    serviceFeeUsdt: SERVICE_FEE,
    feeWallet: FEE_WALLET,
    relayAddress: cfg.relay_address,
    steps: [
      { kind: 'transfer', estimate: transfer },
      { kind: 'service_fee', estimate: fee }
    ]
  };
}

function cellFromBoc(value: string): Cell {
  const s = value.trim();
  const encoding = /^[0-9a-fA-F]+$/.test(s) && s.length % 2 === 0 ? 'hex' : 'base64';
  return Cell.fromBoc(Buffer.from(s, encoding))[0];
}

async function sponsorInternal(walletAddress: string, signedBodyBoc: string) {
  if (!MNEMONIC) throw new Error('RELAYER_MNEMONIC is not set');
  const words = MNEMONIC.split(/\s+/);
  if (words.length < 12) throw new Error('RELAYER_MNEMONIC looks invalid');
  const keys = await mnemonicToPrivateKey(words);
  const wallet = WalletContractV5R1.create({ workchain: 0, publicKey: keys.publicKey });
  const client = new TonClient({
    endpoint: 'https://toncenter.com/api/v2/jsonRPC',
    apiKey: process.env.TONCENTER_API_KEY || undefined
  });
  const opened = client.open(wallet);
  const seqno = await opened.getSeqno();
  const body = cellFromBoc(signedBodyBoc);
  await opened.sendTransfer({
    seqno,
    secretKey: keys.secretKey,
    sendMode: SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS,
    messages: [
      tonInternal({
        to: Address.parse(walletAddress),
        value: toNano('0.08'),
        bounce: false,
        body
      })
    ]
  });
  return { sponsored: true, relayer: wallet.address.toString({ bounceable: false }) };
}

async function handleSend(body: Json) {
  const publicKey = String(body.walletPublicKey || '');
  const boc = String(body.boc || '');
  const walletAddress = String(body.walletAddress || '');
  const signedBody = String(body.signedBodyBoc || '');
  if (!publicKey) throw new Error('walletPublicKey is required');

  if (DRY_RUN) {
    return { dryRun: true, accepted: true, broadcast: false };
  }

  if (MNEMONIC && signedBody && walletAddress) {
    return sponsorInternal(walletAddress, signedBody);
  }

  if (!boc) throw new Error('boc is required');
  return tonapi('/v2/gasless/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      wallet_public_key: publicKey,
      boc
    })
  });
}

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      json(res, 204, {});
      return;
    }
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/health') {
      json(res, 200, {
        ok: true,
        dryRun: DRY_RUN,
        mode: MNEMONIC ? 'w5-relayer' : 'tonapi-gasless',
        feeWallet: FEE_WALLET,
        serviceFeeUsdt: SERVICE_FEE
      });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/config') {
      const cfg = await tonapi('/v2/gasless/config');
      json(res, 200, {
        ...cfg,
        feeWallet: FEE_WALLET,
        serviceFeeUsdt: SERVICE_FEE,
        usdtMaster: USDT_MASTER,
        mode: MNEMONIC ? 'w5-relayer' : 'tonapi-gasless'
      });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/v1/estimate' || url.pathname === '/v2/gasless/estimate')) {
      const body = JSON.parse((await readBody(req)) || '{}') as Json;
      json(res, 200, await handleEstimate(body));
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/v1/send' || url.pathname === '/v2/gasless/send')) {
      const body = JSON.parse((await readBody(req)) || '{}') as Json;
      json(res, 200, await handleSend(body));
      return;
    }
    json(res, 404, { error: 'not found' });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    json(res, 400, { error: message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('gasless relayer listening on 0.0.0.0:' + PORT + (DRY_RUN ? ' (dry run)' : ''));
});
