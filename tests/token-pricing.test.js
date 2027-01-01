'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const pricing = require('../js/token-pricing.js');

const TON = '0:' + '0'.repeat(64);
const USDT = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
const TOKEN = '0:' + '1'.repeat(64);
const POOL = '0:' + '2'.repeat(64);

function fixture(cfg = {}) {
  const pool = {
    address: POOL,
    token0_address: cfg.usdt ? USDT : TON,
    token1_address: TOKEN,
    reserve0: String((cfg.base ?? 1000) * (cfg.usdt ? 1e6 : 1e9)),
    reserve1: String(1000 * 1e9),
    deprecated: false,
    tags: ['pool:type:constant_product']
  };
  const calls = [];
  const prices = {
    TON: { prices: { USD: 2, EUR: 1.8 } },
    [USDT]: { prices: { USD: 1, EUR: 0.9 } },
    [TOKEN]: { prices: { USD: cfg.tonapi ?? (cfg.usdt ? 1 : 2), EUR: 0 } }
  };
  async function fetcher(url, init) {
    calls.push(url);
    if (cfg.fail && url.includes('ston.fi')) throw new Error('offline');
    let data;
    if (url.includes('/v2/rates')) data = { rates: prices };
    else if (url.endsWith('/pools/query')) data = { pool_list: cfg.noPool ? [] : [pool] };
    else if (url.includes('/pools/by_market/')) {
      const quote = url.split('/').pop();
      data = { pool_list: !cfg.noPool && quote === pool.token0_address ? [pool] : [] };
    } else if (url.includes('/assets/')) {
      data = { asset: { contract_address: TOKEN, decimals: 9, blacklisted: !!cfg.stonBlacklist,
        dex_usd_price: String(Number(pool.reserve0) / (cfg.usdt ? 1e6 : 1e9) / 1000 * (cfg.usdt ? 1 : 2)) } };
    } else throw new Error('Unexpected URL ' + url);
    return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return { calls, run: async (token = {}, options = {}) => {
    const result = await pricing.resolve([{ address: TOKEN, decimals: 9, verification: 'none', ...token }],
      { fetch: fetcher, currency: 'eur', ...options });
    return result.get(token.address || TOKEN);
  } };
}

describe('liquidity-based token pricing', () => {
  it('normalizes friendly and raw TON addresses', () => {
    assert.equal(pricing.normalize('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs'), USDT);
    assert.equal(pricing.normalize('EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c'), TON);
    assert.equal(pricing.normalize('EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDa'), '');
  });
  it('includes a liquid token when TonAPI agrees and converts currency', async () => {
    const r = await fixture().run();
    assert.equal(r.included, true);
    assert.equal(r.usd, 2);
    assert.equal(r.price, 1.8);
    assert.equal(r.liquidity, 4000);
  });
  it('prices a USDT pool', async () => {
    const r = await fixture({ usdt: true }).run();
    assert.equal(r.included, true);
    assert.equal(r.usd, 1);
    assert.equal(r.liquidity, 2000);
  });
  it('excludes tokens without pools or with low liquidity', async () => {
    assert.equal((await fixture({ noPool: true }).run()).reason, 'noPool');
    const r = await fixture({ base: 100, tonapi: 0.2 }).run();
    assert.equal(r.included, false);
    assert.equal(r.reason, 'lowLiquidity');
  });
  it('excludes disagreeing or unconfirmed prices', async () => {
    assert.equal((await fixture({ tonapi: 5 }).run()).reason, 'disagreement');
    assert.equal((await fixture({ tonapi: 0 }).run()).reason, 'unconfirmed');
  });
  it('respects both blacklists', async () => {
    const f = fixture();
    assert.equal((await f.run({ verification: 'blacklist' })).reason, 'blacklistTonapi');
    assert.equal(f.calls.length, 0);
    assert.equal((await fixture({ stonBlacklist: true }).run()).reason, 'blacklistSton');
  });
  it('reports an API failure instead of claiming there is no pool', async () => {
    assert.equal((await fixture({ fail: true }).run()).reason, 'unavailable');
  });
  it('does not use mainnet prices on testnet', async () => {
    const f = fixture();
    assert.equal((await f.run({}, { testnet: true })).reason, 'testnet');
    assert.equal(f.calls.length, 0);
  });
  it('provides every UI message in Slovak, English and Russian', () => {
    for (const key of ['source','included','checking','title','intro','link','blacklistTonapi','blacklistSton',
      'noPool','lowLiquidity','disagreement','unconfirmed','unavailable','testnet']) {
      const values = ['sk','en','ru'].map(l => pricing.text(l,key,{n:1,liquidity:1}));
      assert.equal(new Set(values).size, 3, key);
    }
  });
});
