#!/usr/bin/env node
// Queued minter for TON Portfolio Pass.
// Finds confirmed incoming payments to the owner wallet with comment "tppass-..." and at least
// the pass price, then mints the next collection index to the payer.
// Dry run by default. Pass --send to broadcast. The owner key is read only from
// WALLET_PRIVATE_KEY in the env file (default /workspace/evaa-liquidator/.env). Never printed.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const LEDGER = process.env.PASS_LEDGER || fileURLToPath(new URL('./pass-ledger.json', import.meta.url));

// Serialize every send run, including manual ones, so two processes cannot mint the same payment.
if (process.argv.includes('--send') && process.env.PASS_MINT_LOCK_HELD !== '1') {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  const r = spawnSync('flock', ['-n', '-E', '75', LEDGER + '.lock', process.execPath, fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, PASS_MINT_LOCK_HELD: '1' }
  });
  if (r.status === 75) { console.log('another mint run holds the lock, skipping'); process.exit(0); }
  process.exit(r.status ?? 1);
}

const { mnemonicToPrivateKey } = await import('@ton/crypto');
const { WalletContractV5R1 } = await import('@ton/ton');
const { createLiteserver, decodeTransaction } = await import('./liteserver.mjs');
const { Address, Cell, beginCell, contractAddress, internal, storeMessage, toNano, SendMode } = await import('@ton/core');

export const OWNER = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';
export const COLLECTION = 'EQBT8plqZAxKfWWyY2M8cbwuLIru4EjfL5tppJCKc2_5L6Po';
const PRICE = toNano(process.env.PASS_PRICE_TON || '1');
const MINT_VALUE = toNano('0.03');
const ITEM_AMOUNT = toNano('0.025');
const MIN_RESERVE = toNano('0.1');
const FEE_RESERVE = toNano('0.005');
const COMMENT_RE = /^tppass-[a-z0-9]{8,32}$/;
// The pass went on sale on 2027-01-02.
const SALES_START = Date.parse('2027-01-02T00:00:00Z') / 1000;
const send = process.argv.includes('--send');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (a) => Address.parse(a).toRawString().toLowerCase();

async function api(p, allow404 = false) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch('https://tonapi.io/v2/' + p, { signal: AbortSignal.timeout(20000) });
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * (i + 1)); continue; }
    if (allow404 && r.status === 404) return null;
    if (!r.ok) throw new Error('tonapi ' + r.status + ' ' + p);
    return r.json();
  }
  throw new Error('tonapi rate limited');
}

function readMnemonic() {
  const file = process.env.PASS_MINTER_ENV_FILE || '/workspace/evaa-liquidator/.env';
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^\s*(export\s+)?WALLET_PRIVATE_KEY\s*=/.test(l));
  if (!line) throw new Error('minter key not found');
  return line.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
}

function decodeComment(body) {
  if (!body) return '';
  try {
    const s = Cell.fromBoc(Buffer.from(body, 'hex'))[0].beginParse();
    if (s.remainingBits < 32 || s.loadUint(32) !== 0) return '';
    if (s.remainingBits % 8 !== 0 || s.remainingRefs !== 0) return '';
    return s.loadBuffer(s.remainingBits / 8).toString('utf8').trim();
  } catch {
    return '';
  }
}

/** Extract a confirmed pass payment from a transaction of the owner wallet. */
export function paymentFromTransaction(tx) {
  const m = tx?.in_msg;
  if (!tx || tx.success !== true || tx.aborted || !m || m.msg_type !== 'int_msg' || m.bounced) return null;
  if (!m.source?.address || !m.destination?.address || !tx.hash) return null;
  try {
    if (raw(m.destination.address) !== raw(OWNER)) return null;
    const comment = decodeComment(m.raw_body);
    if (!COMMENT_RE.test(comment)) return null;
    if (BigInt(m.value || 0) < PRICE) return null;
    return {
      comment,
      payer: Address.parse(m.source.address).toString({ urlSafe: true, bounceable: false }),
      amount: String(m.value),
      timestamp: tx.utime,
      eventId: tx.hash,
      txHash: tx.hash
    };
  } catch {
    return null;
  }
}

export function unprocessed(payments, ledger) {
  const entries = [...(ledger.minted || []), ...(ledger.inflight ? [ledger.inflight] : [])];
  const comments = new Set(entries.map((e) => e.comment));
  const hashes = new Set(entries.flatMap((e) => [e.txHash, e.eventId]).filter(Boolean));
  const out = [];
  for (const p of payments) {
    if (comments.has(p.comment) || hashes.has(p.txHash)) continue;
    comments.add(p.comment);
    hashes.add(p.txHash);
    out.push(p);
  }
  return out;
}

let lite = null;
let liteDisabled = process.env.TON_LITESERVERS === '0';

async function withLiteserver(primary, fallback) {
  if (!liteDisabled) {
    try {
      if (!lite) lite = createLiteserver({ timeoutMs: 60000 });
      return { source: 'liteserver', value: await primary(lite) };
    } catch (e) {
      liteDisabled = true;
      if (lite) { lite.close(); lite = null; }
      console.error('liteserver unavailable, using tonapi: ' + e.message);
    }
  }
  return { source: 'tonapi', value: await fallback() };
}

async function transactionsSince(account, since) {
  const r = await withLiteserver(async (client) => {
    const data = await client.request({ op: 'transactions', address: raw(account), since });
    const txs = [];
    for (const encoded of data.transactions) txs.push(await decodeTransaction(encoded, account));
    return txs;
  }, () => tonapiTransactionsSince(account, since));
  transactionSource = r.source;
  return r.value;
}

let transactionSource = null;

async function tonapiTransactionsSince(account, since) {
  const out = [];
  let before;
  for (let page = 0; page < 50; page++) {
    const q = 'blockchain/accounts/' + raw(account) + '/transactions?limit=100' + (before ? '&before_lt=' + before : '');
    const data = await api(q);
    const txs = data.transactions || [];
    out.push(...txs.filter((t) => Number(t.utime) >= since));
    if (txs.length < 100 || txs.some((t) => Number(t.utime) < since)) return out;
    const last = txs[txs.length - 1].lt;
    if (String(last) === String(before)) throw new Error('tonapi pagination did not advance');
    before = last;
    await sleep(1100);
  }
  throw new Error('too many transactions to scan completely; no mint sent');
}

async function incomingPayments() {
  const txs = await transactionsSince(OWNER, SALES_START);
  console.log(JSON.stringify({ source: transactionSource, transactions: txs.length }));
  paymentTransactions = new Map(txs.map((t) => [t.hash, t]));
  return txs.sort((a, b) => Number(BigInt(a.lt) - BigInt(b.lt))).map(paymentFromTransaction).filter(Boolean);
}

async function collectionState() {
  const acc = (await withLiteserver(async (client) => {
    const a = await client.request({ op: 'account', address: raw(COLLECTION) });
    return { status: a.status, data: a.data ? Buffer.from(a.data, 'base64').toString('hex') : null };
  }, () => api('blockchain/accounts/' + COLLECTION))).value;
  if (acc.status !== 'active') throw new Error('collection is not active');
  const s = Cell.fromBoc(Buffer.from(acc.data, 'hex'))[0].beginParse();
  const owner = s.loadAddress();
  if (!owner.equals(Address.parse(OWNER))) throw new Error('collection owner mismatch');
  const index = s.loadUint(64);
  s.loadRef();
  const itemCode = s.loadRef();
  return { index, itemCode };
}

function itemAddress(itemCode, index) {
  const data = beginCell().storeUint(index, 64).storeAddress(Address.parse(COLLECTION)).endCell();
  return contractAddress(0, { code: itemCode, data });
}

function mintBody(index, to, queryId) {
  const individual = beginCell().storeBuffer(Buffer.from('1.json')).endCell();
  return beginCell().storeUint(1, 32).storeUint(BigInt(queryId), 64).storeUint(index, 64).storeCoins(ITEM_AMOUNT)
    .storeRef(beginCell().storeAddress(Address.parse(to)).storeRef(individual).endCell()).endCell();
}

function mintQuery(message) {
  if (!message?.raw_body) return null;
  try {
    const s = Cell.fromBoc(Buffer.from(message.raw_body, 'hex'))[0].beginParse();
    if (s.remainingBits < 96 || s.loadUint(32) !== 1) return null;
    return s.loadUintBig(64).toString();
  } catch {
    return null;
  }
}

let paymentTransactions = new Map();

async function confirmPayment(p) {
  const tx = paymentTransactions.get(p.txHash);
  if (!tx) throw new Error('payment transaction missing');
  const r = await withLiteserver(async (client) => {
    const data = await client.request({ op: 'confirm', address: raw(OWNER), lt: String(tx.lt), hash: p.txHash });
    return decodeTransaction(data.transaction, OWNER);
  }, async () => {
    const data = await api('blockchain/transactions/' + p.txHash);
    return data;
  });
  // tonapi may encode hashes as base64; the original fallback read already used hex.
  const got = r.value;
  const normalize = (h) => /^[0-9a-fA-F]{64}$/.test(String(h || '')) ? String(h).toLowerCase() : Buffer.from(String(h || ''), 'base64').toString('hex');
  const normalized = { ...got, hash: normalize(got.hash) };
  const confirmed = paymentFromTransaction(normalized);
  if (!confirmed || confirmed.txHash !== p.txHash || confirmed.comment !== p.comment || confirmed.payer !== p.payer || confirmed.amount !== p.amount) {
    throw new Error('pass payment could not be confirmed: ' + p.txHash);
  }
  console.log(JSON.stringify({ confirmedPayment: p.txHash, source: r.source }));
}

function same(a, b) {
  try { return !!a && raw(a) === raw(b); } catch { return false; }
}

async function main() {
  const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { minted: [] };
  if (!Array.isArray(ledger.minted)) throw new Error('invalid ledger');
  const save = () => {
    fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
    const tmp = LEDGER + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(ledger, null, 2));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, LEDGER);
  };

  // Returns true when there is no unresolved attempt. Never resends an uncertain attempt.
  async function reconcile() {
    const f = ledger.inflight;
    if (!f) return true;
    if (!send) {
      console.log(JSON.stringify({ inflight: { comment: f.comment, index: f.index, item: f.item }, mode: 'dry-run' }));
      return false;
    }
    const since = Math.floor(Date.parse(f.attemptedAt) / 1000) - 60;
    const collectionTxs = await transactionsSince(COLLECTION, since);
    const c = collectionTxs.find((t) => same(t.in_msg?.source?.address, OWNER) && mintQuery(t.in_msg) === f.queryId);
    if (c) {
      const deployed = c.success && !c.aborted && (c.out_msgs || []).some((o) => same(o.destination?.address, f.item));
      if (!deployed) {
        console.log(JSON.stringify({ mintFailed: f.comment, collectionTx: c.hash, retry: 'later' }));
        delete ledger.inflight;
        save();
        return true;
      }
      const item = (await withLiteserver(
        (client) => client.request({ op: 'account', address: raw(f.item) }),
        () => api('blockchain/accounts/' + f.item, true)
      )).value;
      if (!item || item.status !== 'active' || !item.data) return false;
      const { ...entry } = f;
      ledger.minted.push({ ...entry, collectionTx: c.hash, mintedAt: new Date().toISOString() });
      delete ledger.inflight;
      save();
      console.log(JSON.stringify({ minted: { index: f.index, item: f.item, owner: f.payer, paymentTx: f.txHash, collectionTx: c.hash } }));
      return true;
    }
    // Retry only if the signed wallet message expired and the wallet never sent it.
    if (Math.floor(Date.now() / 1000) > f.validUntil + 300) {
      const walletTxs = await transactionsSince(OWNER, since);
      const sentByWallet = walletTxs.some((t) => (t.out_msgs || []).some((o) => same(o.destination?.address, COLLECTION) && mintQuery(o) === f.queryId));
      if (!sentByWallet) {
        console.log(JSON.stringify({ mintExpired: f.comment, retry: 'later' }));
        delete ledger.inflight;
        save();
        return true;
      }
      console.log(JSON.stringify({ waitingForCollection: f.comment, index: f.index }));
    }
    return false;
  }

  const payments = await incomingPayments();
  if (ledger.inflight) {
    try {
      await reconcile();
    } catch (e) {
      console.error('reconcile failed: ' + e.message);
      throw e;
    }
  }
  const pending = unprocessed(payments, ledger);
  console.log(`${pending.length} pending ` + JSON.stringify({
    mode: send ? 'send' : 'dry-run',
    payments: payments.length,
    alreadyMinted: ledger.minted.length,
    inflight: ledger.inflight ? 1 : 0,
    pending: pending.map((p) => ({ comment: p.comment, paymentTx: p.txHash, payer: p.payer, ton: Number(p.amount) / 1e9 }))
  }));
  if (ledger.inflight || !pending.length) return;

  let wallet = null;
  let kp = null;
  if (send) {
    const words = readMnemonic().toLowerCase().split(/\s+/);
    kp = await mnemonicToPrivateKey(words);
    wallet = WalletContractV5R1.create({ workchain: 0, publicKey: kp.publicKey });
    if (wallet.address.toString({ bounceable: false }) !== OWNER) throw new Error('minter wallet mismatch');
  }
  const collection = Address.parse(COLLECTION);

  for (const p of pending) {
    const state = await collectionState();
    const index = state.index;
    const item = itemAddress(state.itemCode, index);
    await confirmPayment(p);
    const balance = BigInt((await withLiteserver(
      (client) => client.request({ op: 'account', address: raw(OWNER) }),
      () => api('accounts/' + raw(OWNER))
    )).value.balance);
    if (balance - MINT_VALUE - FEE_RESERVE < MIN_RESERVE) {
      console.log(JSON.stringify({ deferred: p.comment, reason: 'owner balance would drop below 0.1 TON', balanceTon: Number(balance) / 1e9 }));
      return;
    }
    console.log(JSON.stringify({ mint: { index, to: p.payer, comment: p.comment, paymentTx: p.txHash }, balanceTon: Number(balance) / 1e9, mode: send ? 'send' : 'dry-run' }));
    if (!send) continue;

    const seqno = (await api('wallet/' + raw(OWNER) + '/seqno')).seqno;
    const queryId = BigInt('0x' + crypto.randomBytes(8).toString('hex')).toString();
    const validUntil = Math.floor(Date.now() / 1000) + 120;
    const msg = internal({ to: collection, value: MINT_VALUE, bounce: true, body: mintBody(index, p.payer, queryId) });
    const transfer = wallet.createTransfer({ seqno, secretKey: kp.secretKey, sendMode: SendMode.PAY_GAS_SEPARATELY, timeout: validUntil, messages: [msg] });
    const ext = beginCell().store(storeMessage({ info: { type: 'external-in', dest: wallet.address, importFee: 0n }, body: transfer })).endCell();

    // Persist before broadcasting. If the result is unknown, later polls reconcile instead of minting again.
    ledger.inflight = { ...p, index, item: item.toString(), queryId, seqno, validUntil, attemptedAt: new Date().toISOString() };
    save();
    try {
      const r = await fetch('https://toncenter.com/api/v2/jsonRPC', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'sendBoc', params: { boc: ext.toBoc().toString('base64') } }),
        signal: AbortSignal.timeout(20000)
      });
      const res = await r.json();
      if (!res.ok) console.error('broadcast response: ' + JSON.stringify(res.error));
    } catch (e) {
      console.error('broadcast result unknown: ' + e.message);
    }

    let resolved = false;
    for (let i = 0; i < 15 && !resolved; i++) {
      await sleep(4000);
      try { resolved = await reconcile(); } catch (e) { console.error('confirmation check: ' + e.message); }
    }
    if (!resolved) {
      console.log(JSON.stringify({ awaitingConfirmation: p.comment, index }));
      return;
    }
    if (unprocessed([p], ledger).length) return;
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    await main();
  } finally {
    if (lite) lite.close();
  }
}
