#!/usr/bin/env node
// Queued minter for TON Portfolio Pass.
// Finds incoming payments to the owner wallet with comment "tppass-..." and at least
// the pass price, then mints the next collection index to the payer.
// Dry run by default. Pass --send to broadcast. The owner key is read from
// PASS_MINTER_MNEMONIC (env) or from WALLET_PRIVATE_KEY in the env file given by
// PASS_MINTER_ENV_FILE (default /workspace/evaa-liquidator/.env). Never printed.
import fs from 'fs';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { WalletContractV5R1 } from '@ton/ton';
import { Address, beginCell, internal, storeMessage, toNano, SendMode } from '@ton/core';

const OWNER = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';
const COLLECTION = 'EQBT8plqZAxKfWWyY2M8cbwuLIru4EjfL5tppJCKc2_5L6Po';
const PRICE = toNano(process.env.PASS_PRICE_TON || '1');
const MINT_VALUE = toNano('0.03');
const ITEM_AMOUNT = toNano('0.025');
const MIN_RESERVE = toNano('0.1');
const COMMENT_RE = /^tppass-[a-z0-9]{8,32}$/;
const LEDGER = process.env.PASS_LEDGER || new URL('./pass-ledger.json', import.meta.url).pathname;
const send = process.argv.includes('--send');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (a) => Address.parse(a).toRawString().toLowerCase();

async function api(path) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch('https://tonapi.io/v2/' + path);
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * (i + 1)); continue; }
    if (!r.ok) throw new Error('tonapi ' + r.status + ' ' + path);
    return r.json();
  }
  throw new Error('tonapi rate limited');
}

function readMnemonic() {
  if (process.env.PASS_MINTER_MNEMONIC) return process.env.PASS_MINTER_MNEMONIC;
  const file = process.env.PASS_MINTER_ENV_FILE || '/workspace/evaa-liquidator/.env';
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => /^\s*(export\s+)?WALLET_PRIVATE_KEY\s*=/.test(l));
  if (!line) throw new Error('minter key not found');
  return line.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
}

async function incomingPayments() {
  const out = [];
  let before;
  for (let page = 0; page < 10; page++) {
    const q = 'accounts/' + raw(OWNER) + '/events?limit=100' + (before ? '&before_lt=' + before : '');
    const data = await api(q);
    for (const ev of data.events || []) {
      for (const a of ev.actions || []) {
        if (a.type !== 'TonTransfer' || a.status !== 'ok') continue;
        const t = a.TonTransfer || {};
        const comment = String(t.comment || '').trim();
        if (!COMMENT_RE.test(comment)) continue;
        if (raw(t.recipient?.address) !== raw(OWNER)) continue;
        if (BigInt(t.amount || 0) < PRICE) continue;
        out.push({ comment, payer: Address.parse(t.sender.address).toString({ urlSafe: true, bounceable: false }), amount: String(t.amount), timestamp: ev.timestamp, eventId: ev.event_id });
      }
    }
    if (!data.next_from || (data.events || []).length < 100) break;
    before = data.next_from;
  }
  const seen = new Set();
  return out.filter((p) => (seen.has(p.comment) ? false : seen.add(p.comment))).sort((a, b) => a.timestamp - b.timestamp);
}

async function nextIndex() {
  const c = await api('nfts/collections/' + COLLECTION);
  return Number(c.next_item_index);
}

function mintBody(index, to) {
  const individual = beginCell().storeBuffer(Buffer.from('1.json')).endCell();
  return beginCell().storeUint(1, 32).storeUint(0, 64).storeUint(index, 64).storeCoins(ITEM_AMOUNT)
    .storeRef(beginCell().storeAddress(Address.parse(to)).storeRef(individual).endCell()).endCell();
}

const ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : { minted: [] };
const save = () => fs.writeFileSync(LEDGER, JSON.stringify(ledger, null, 2));

const payments = await incomingPayments();
const done = new Set(ledger.minted.map((m) => m.comment));
const pending = payments.filter((p) => !done.has(p.comment));
console.log(JSON.stringify({ payments: payments.length, alreadyMinted: done.size, pending: pending.map((p) => ({ comment: p.comment, payer: p.payer, ton: Number(p.amount) / 1e9 })) }));
if (!pending.length) process.exit(0);

const words = readMnemonic().toLowerCase().split(/\s+/);
const kp = await mnemonicToPrivateKey(words);
const wallet = WalletContractV5R1.create({ workchain: 0, publicKey: kp.publicKey });
if (wallet.address.toString({ bounceable: false }) !== OWNER) throw new Error('minter wallet mismatch');
const collection = Address.parse(COLLECTION);

for (const p of pending) {
  const index = await nextIndex();
  const balance = BigInt((await api('accounts/' + raw(OWNER))).balance);
  if (balance - MINT_VALUE - toNano('0.005') < MIN_RESERVE) throw new Error('owner balance would drop below 0.1 TON, stop');
  console.log(JSON.stringify({ mint: { index, to: p.payer, comment: p.comment }, balanceTon: Number(balance) / 1e9, mode: send ? 'send' : 'dry-run' }));
  if (!send) continue;
  const seqno = (await api('wallet/' + raw(OWNER) + '/seqno')).seqno;
  const msg = internal({ to: collection, value: MINT_VALUE, bounce: true, body: mintBody(index, p.payer) });
  const transfer = wallet.createTransfer({ seqno, secretKey: kp.secretKey, sendMode: SendMode.PAY_GAS_SEPARATELY, timeout: Math.floor(Date.now() / 1000) + 120, messages: [msg] });
  const ext = beginCell().store(storeMessage({ info: { type: 'external-in', dest: wallet.address, importFee: 0n }, body: transfer })).endCell();
  const r = await fetch('https://toncenter.com/api/v2/jsonRPC', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 1, jsonrpc: '2.0', method: 'sendBoc', params: { boc: ext.toBoc().toString('base64') } }) });
  const res = await r.json();
  if (!res.ok) throw new Error('send failed: ' + JSON.stringify(res.error));
  let confirmed = false;
  for (let i = 0; i < 30 && !confirmed; i++) {
    await sleep(3000);
    if ((await nextIndex()) > index) confirmed = true;
  }
  if (!confirmed) throw new Error('mint not confirmed for ' + p.comment + '; check before rerun');
  const item = await api('nfts/collections/' + COLLECTION + '/items?limit=1000');
  const minted = (item.nft_items || []).find((n) => Number(n.index) === index);
  if (!minted || raw(minted.owner.address) !== raw(p.payer)) throw new Error('minted item owner mismatch at index ' + index);
  ledger.minted.push({ ...p, index, item: minted.address, mintedAt: new Date().toISOString() });
  save();
  console.log(JSON.stringify({ minted: { index, item: minted.address, owner: p.payer } }));
}
