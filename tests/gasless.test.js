'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Address, Cell, beginCell, loadMessageRelaxed } = require('@ton/core');
const g = require('../js/gasless.js');

const RECIPIENT = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';
const RELAY = '0:7ae5056c3fd9406f9bbbe7c7089cd4c40801d9075486cbedb7ce12df119eacf1';
const JETTON_WALLET = '0:4a608fb63e3cb201ed29f6e2affe559fd765e9d28b59735ec708770da4310c5b';

describe('address validation', () => {
  it('accepts friendly and raw TON addresses', () => {
    assert.equal(g.validAddress(RECIPIENT), true);
    assert.equal(g.validAddress('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'), true);
    assert.equal(g.validAddress(RELAY), true);
  });

  it('rejects empty, short, and garbage values', () => {
    assert.equal(g.validAddress(''), false);
    assert.equal(g.validAddress('EQ123'), false);
    assert.equal(g.validAddress('not-an-address'), false);
    assert.throws(() => g.parseAddress('nope'), /invalid address/);
  });

  it('treats UQ and EQ forms of the same account as equal', () => {
    const bounceable = Address.parse(RECIPIENT).toString({ bounceable: true });
    assert.equal(g.addressesEqual(RECIPIENT, bounceable), true);
    assert.equal(g.addressesEqual(RECIPIENT, g.USDT_MASTER), false);
  });
});

describe('USDt amounts and fees', () => {
  it('parses USDt with 6 decimals and a comma separator', () => {
    assert.equal(g.parseUsdt('1.5'), 1500000n);
    assert.equal(g.parseUsdt('0,25'), 250000n);
    assert.equal(g.parseUsdt('10'), 10000000n);
  });

  it('rejects invalid or over-precise amounts', () => {
    assert.throws(() => g.parseUsdt(''), /bad amount/);
    assert.throws(() => g.parseUsdt('-1'), /bad amount/);
    assert.throws(() => g.parseUsdt('1.1234567'), /too many decimals/);
  });

  it('adds recipient amount, service fee, and both network commissions', () => {
    const q = g.quoteTotals({
      amount: '10',
      serviceFee: '0.25',
      networkFee: '3154',
      feeNetworkFee: '2800'
    });
    assert.equal(q.amount, 10000000n);
    assert.equal(q.serviceFee, 250000n);
    assert.equal(q.networkFee, 3154n);
    assert.equal(q.feeNetworkFee, 2800n);
    assert.equal(q.total, 10255954n);
    assert.equal(q.recipientGets, 10000000n);
    assert.equal(g.formatUsdt(q.total), '10.255954');
  });

  it('defaults the service fee to 0.25 USDt', () => {
    assert.equal(g.serviceFeeUnits(), 250000n);
    const q = g.quoteTotals({ amount: '1' });
    assert.equal(q.serviceFee, 250000n);
    assert.equal(q.total, 1250000n);
  });

  it('detects insufficient USDt for amount plus fees', () => {
    const q = g.quoteTotals({ amount: '1', networkFee: '3154', feeNetworkFee: '3154' });
    assert.equal(g.hasEnoughUsdt(q.total, q), true);
    assert.equal(g.hasEnoughUsdt(q.total - 1n, q), false);
  });
});

describe('W5 detection', () => {
  it('recognises wallet_v5r1 from TonAPI interfaces', () => {
    assert.equal(g.isW5Interface(['wallet_v5r1']), true);
    assert.equal(g.detectW5FromAccount({ interfaces: ['wallet_v5r1'] }).isW5, true);
  });

  it('flags v4r2 and v3r2 as not W5', () => {
    const v4 = g.detectW5FromAccount({ interfaces: ['wallet_v4r2'] });
    assert.equal(v4.known, true);
    assert.equal(v4.isW5, false);
    assert.equal(v4.version, 'wallet_v4r2');
    assert.equal(g.detectW5FromAccount({ interfaces: ['wallet_v3r2'] }).isW5, false);
  });

  it('leaves unactivated accounts unknown until stateInit is available', () => {
    const d = g.detectW5FromAccount({ status: 'nonexist', interfaces: [] });
    assert.equal(d.known, false);
    assert.equal(d.isW5, false);
  });

  it('matches the official W5R1 code hash', () => {
    assert.equal(g.isW5CodeHash(g.W5_CODE_HASH), true);
    assert.equal(g.isW5CodeHash('00'), false);
  });
});

describe('jetton payload builder', () => {
  it('builds a TEP-74 transfer body with excesses going to the relay', () => {
    const body = g.buildJettonTransferBody({
      amount: '1.5',
      destination: RECIPIENT,
      responseDestination: RELAY
    });
    const cs = body.beginParse();
    assert.equal(cs.loadUint(32), 0xf8a7ea5);
    assert.equal(cs.loadUint(64), 0);
    assert.equal(cs.loadCoins(), 1500000n);
    assert.equal(cs.loadAddress().equals(Address.parse(RECIPIENT)), true);
    assert.equal(cs.loadAddress().equals(Address.parse(RELAY)), true);
    assert.equal(cs.loadBit(), false);
    assert.equal(cs.loadCoins(), 1n);
    assert.equal(cs.loadBit(), false);
  });

  it('wraps the transfer as an internal message to the user jetton wallet', () => {
    const msg = g.buildJettonTransferMessage({
      jettonWallet: JETTON_WALLET,
      amount: 250000n,
      destination: RECIPIENT,
      responseDestination: RELAY
    });
    const parsed = loadMessageRelaxed(Cell.fromBoc(Buffer.from(msg.bocHex, 'hex'))[0].beginParse());
    assert.equal(parsed.info.dest.equals(Address.parse(JETTON_WALLET)), true);
    assert.equal(parsed.info.value.coins, 50000000n);
    assert.equal(msg.tonConnect.amount, '50000000');
    assert.ok(msg.bocBase64.length > 20);
    const body = parsed.body.beginParse();
    assert.equal(body.loadUint(32), 0xf8a7ea5);
    body.loadUint(64);
    assert.equal(body.loadCoins(), 250000n);
  });
});

describe('estimate handling', () => {
  const future = Math.floor(Date.now() / 1000) + 300;
  const payloadHex = beginCell().storeUint(0xf8a7ea5, 32).endCell().toBoc().toString('hex');

  it('normalises commission, expiry, and hex payloads for TON Connect', () => {
    const est = g.normalizeEstimate({
      protocol_name: 'gasless',
      relay_address: RELAY,
      commission: '3154',
      valid_until: future,
      messages: [
        { address: JETTON_WALLET, amount: '50000000', payload: payloadHex }
      ]
    });
    assert.equal(est.commission, 3154n);
    assert.equal(est.commissionUsdt, '0.003154');
    assert.equal(est.messages.length, 1);
    assert.equal(est.messages[0].amount, '50000000');
    assert.equal(g.looksLikeBase64Boc(est.messages[0].payload), true);
  });

  it('rejects expired, empty, or malformed estimates', () => {
    assert.throws(() => g.normalizeEstimate(null), /empty estimate/);
    assert.throws(() => g.normalizeEstimate({ error: 'no protocol found' }), /no protocol found/);
    assert.throws(() => g.normalizeEstimate({
      commission: '1',
      valid_until: 1,
      messages: [{ address: JETTON_WALLET, amount: '1' }]
    }), /expired/);
    assert.throws(() => g.normalizeEstimate({
      commission: '1',
      valid_until: future,
      messages: []
    }), /missing messages/);
    assert.throws(() => g.commissionUnits('1.5'), /bad commission/);
  });
});

describe('signed message wrap', () => {
  it('wraps a base64 internal message as an external boc', () => {
    const dest = Address.parse(RECIPIENT);
    const body = beginCell().storeUint(0x73696e74, 32).storeUint(1, 32).endCell();
    const internalBoc = beginCell()
      .storeWritable(require('@ton/core').storeMessageRelaxed(require('@ton/core').internal({
        to: dest, bounce: false, value: 0n, body
      })))
      .endCell()
      .toBoc()
      .toString('base64');
    const wrapped = g.wrapInternalBoc(internalBoc);
    assert.equal(g.looksLikeBase64Boc(wrapped.bocBase64), true);
    assert.match(wrapped.bocHex, /^b5ee9c72/);
    const extracted = g.extractSignedBody(internalBoc);
    assert.equal(extracted.destination, dest.toRawString());
  });
});
