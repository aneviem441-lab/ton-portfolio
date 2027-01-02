/* TON Portfolio Pass helpers.
   Works in the browser (window.TonPass) and in Node tests (module.exports).
   Cell encoding needs @ton/core, supplied as window.TonCore / require('@ton/core'). */
(function (root, factory) {
  const core = (typeof module === 'object' && module.exports) ? require('@ton/core') : null;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TonPass = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (nodeCore) {
  'use strict';

  const PASS_PRICE_TON = '1';
  const PASS_RECIPIENT = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';
  const PASS_COLLECTION = 'EQBT8plqZAxKfWWyY2M8cbwuLIru4EjfL5tppJCKc2_5L6Po';
  const COMMENT_PREFIX = 'tppass-';
  const TONAPI = 'https://tonapi.io/v2';
  const COMMENT_RE = /^tppass-[a-z0-9]{8,32}$/;

  function core() {
    const c = nodeCore || (typeof window !== 'undefined' ? window.TonCore : null);
    if (!c) throw new Error('TON core is not loaded');
    return c;
  }

  function raw(address) {
    return core().Address.parse(address).toRawString().toLowerCase();
  }

  function priceNano(priceTon) {
    const [whole, frac = ''] = String(priceTon == null ? PASS_PRICE_TON : priceTon).split('.');
    return BigInt(whole) * 1000000000n + BigInt((frac + '000000000').slice(0, 9));
  }

  function newComment(randomBytes) {
    const bytes = randomBytes || (typeof crypto !== 'undefined' && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint8Array(6))
      : null);
    if (!bytes) throw new Error('No secure random source');
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return COMMENT_PREFIX + hex;
  }

  function commentPayload(comment) {
    if (!COMMENT_RE.test(comment)) throw new Error('Bad pass comment');
    const { beginCell } = core();
    return beginCell().storeUint(0, 32).storeStringTail(comment).endCell().toBoc().toString('base64');
  }

  /** TON Connect transaction for buying one pass. */
  function buildPurchase(comment, chain, priceTon) {
    return {
      validUntil: Math.floor(Date.now() / 1000) + 300,
      network: String(chain || '-239'),
      messages: [{
        address: PASS_RECIPIENT,
        amount: priceNano(priceTon).toString(),
        payload: commentPayload(comment)
      }]
    };
  }

  function eventPaysPass(event, comment, buyerRaw) {
    for (const action of event.actions || []) {
      if (action.type !== 'TonTransfer' || action.status !== 'ok') continue;
      const t = action.TonTransfer || {};
      if (String(t.comment || '').trim() !== comment) continue;
      try {
        if (raw(t.recipient && t.recipient.address) !== raw(PASS_RECIPIENT)) continue;
        if (buyerRaw && raw(t.sender && t.sender.address) !== buyerRaw) continue;
      } catch (_) { continue; }
      if (BigInt(t.amount || 0) < priceNano()) continue;
      return { amount: String(t.amount), timestamp: event.timestamp, eventId: event.event_id };
    }
    return null;
  }

  async function getJson(fetchImpl, url) {
    const r = await fetchImpl(url, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('tonapi ' + r.status);
    return r.json();
  }

  /** Looks for the buyer's payment with this comment among recent incoming transfers. */
  async function findPayment(comment, buyer, fetchImpl) {
    const f = fetchImpl || fetch;
    const buyerRaw = buyer ? raw(buyer) : null;
    const data = await getJson(f, TONAPI + '/accounts/' + raw(PASS_RECIPIENT) + '/events?limit=100');
    for (const event of data.events || []) {
      const paid = eventPaysPass(event, comment, buyerRaw);
      if (paid) return paid;
    }
    return null;
  }

  /** True when the wallet owns an NFT from the pass collection. */
  async function holdsPass(wallet, fetchImpl) {
    const f = fetchImpl || fetch;
    const walletRaw = raw(wallet);
    const data = await getJson(f, TONAPI + '/accounts/' + walletRaw + '/nfts?collection=' + PASS_COLLECTION + '&limit=100&indirect_ownership=false');
    return (data.nft_items || []).some((item) => {
      try {
        return raw(item.collection && item.collection.address) === raw(PASS_COLLECTION)
          && raw(item.owner && item.owner.address) === walletRaw;
      } catch (_) { return false; }
    });
  }

  return {
    PASS_PRICE_TON,
    PASS_RECIPIENT,
    PASS_COLLECTION,
    COMMENT_PREFIX,
    COMMENT_RE,
    priceNano,
    newComment,
    commentPayload,
    buildPurchase,
    eventPaysPass,
    findPayment,
    holdsPass
  };
});
