'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { Address, Cell } = require('@ton/core');
const p = require('../js/pass.js');

const BUYER = 'UQCELV4NjXEKds3t_JO0axEwfi58nq0GpVtfuXKj84qyIx0f';
const rawOf = (a) => Address.parse(a).toRawString().toLowerCase();

describe('TON Portfolio Pass purchase', () => {
  it('uses a fixed 1 TON price paid to the main wallet',
    () => {
      assert.equal(p.PASS_PRICE_TON, '1');
      assert.equal(p.priceNano().toString(), '1000000000');
      assert.equal(p.PASS_RECIPIENT, 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq');
    });

  it('creates unique comments with the pass prefix', () => {
    const a = p.newComment();
    const b = p.newComment();
    assert.match(a, p.COMMENT_RE);
    assert.notEqual(a, b);
  });

  it('builds a TON Connect transaction with a text comment payload', () => {
    const tx = p.buildPurchase('tppass-0123abcd', '-239');
    assert.equal(tx.messages.length, 1);
    assert.equal(tx.messages[0].address, p.PASS_RECIPIENT);
    assert.equal(tx.messages[0].amount, '1000000000');
    const s = Cell.fromBase64(tx.messages[0].payload).beginParse();
    assert.equal(s.loadUint(32), 0);
    assert.equal(s.loadStringTail(), 'tppass-0123abcd');
    assert.throws(() => p.buildPurchase('hello', '-239'));
  });

  it('matches only a successful payment of at least the price with the same comment, sender and recipient', () => {
    const ev = (over = {}) => ({
      timestamp: 1,
      event_id: 'e',
      actions: [{
        type: 'TonTransfer',
        status: 'ok',
        TonTransfer: {
          sender: { address: rawOf(BUYER) },
          recipient: { address: rawOf(p.PASS_RECIPIENT) },
          amount: 1000000000,
          comment: 'tppass-0123abcd',
          ...over
        }
      }]
    });
    assert.ok(p.eventPaysPass(ev(), 'tppass-0123abcd', rawOf(BUYER)));
    assert.equal(p.eventPaysPass(ev({ amount: 999999999 }), 'tppass-0123abcd', rawOf(BUYER)), null);
    assert.equal(p.eventPaysPass(ev({ comment: 'tppass-ffffffff' }), 'tppass-0123abcd', rawOf(BUYER)), null);
    assert.equal(p.eventPaysPass(ev({ recipient: { address: rawOf(BUYER) } }), 'tppass-0123abcd', rawOf(BUYER)), null);
    assert.equal(p.eventPaysPass(ev({ sender: { address: rawOf(p.PASS_RECIPIENT) } }), 'tppass-0123abcd', rawOf(BUYER)), null);
  });

  it('detects a pass holder from tonapi nft list', async () => {
    const fake = (items) => async () => ({ ok: true, json: async () => ({ nft_items: items }) });
    const item = { collection: { address: rawOf(p.PASS_COLLECTION) }, owner: { address: rawOf(BUYER) } };
    assert.equal(await p.holdsPass(BUYER, fake([item])), true);
    assert.equal(await p.holdsPass(BUYER, fake([])), false);
    assert.equal(await p.holdsPass(BUYER, fake([{ ...item, owner: { address: rawOf(p.PASS_RECIPIENT) } }])), false);
  });
});
