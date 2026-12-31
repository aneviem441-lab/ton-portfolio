'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const convert = require('../js/convert.js');

const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function memoryStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
    dump() { return data; }
  };
}

describe('ad traffic detection', () => {
  it('treats click_id, utm_source=ime, and ref=ad as ad landings', () => {
    assert.equal(convert.isAdTraffic('?click_id=abc'), true);
    assert.equal(convert.isAdTraffic('utm_source=ime'), true);
    assert.equal(convert.isAdTraffic('?ref=ad'), true);
    assert.equal(convert.isAdTraffic('?utm_source=IME'), true);
  });

  it('ignores ordinary visits', () => {
    assert.equal(convert.isAdTraffic(''), false);
    assert.equal(convert.isAdTraffic('?lang=en'), false);
    assert.equal(convert.isAdTraffic('?utm_source=google'), false);
    assert.equal(convert.isAdTraffic('?ref=friend'), false);
  });
});

describe('click_id persistence', () => {
  it('stores click_id from the landing URL', () => {
    const storage = memoryStorage();
    assert.equal(convert.persistClickId('?click_id=clk_99&utm_source=ime', storage), 'clk_99');
    assert.equal(storage.getItem(convert.CLICK_KEY), 'clk_99');
  });

  it('restores a stored click_id into the URL without dropping other params', () => {
    const storage = memoryStorage({ ime_click_id: 'clk_99' });
    assert.equal(convert.persistClickId('?lang=en', storage), 'clk_99');
    assert.equal(
      convert.hrefWithClickId('https://tonportfolio.app/?lang=en', 'clk_99'),
      '/?lang=en&click_id=clk_99'
    );
  });

  it('does not overwrite a click_id already in the URL', () => {
    assert.equal(
      convert.hrefWithClickId('https://tonportfolio.app/?click_id=live', 'stored'),
      '/?click_id=live'
    );
  });
});

describe('popular pairs and share link', () => {
  it('exposes the bot-app popular pairs and the ad default swap', () => {
    assert.deepEqual(convert.POPULAR_PAIRS.map((p) => p.label), [
      'TON→USDT', 'USDT→TON', 'STON→TON', 'NOT→TON'
    ]);
    assert.deepEqual(convert.AD_SWAP, { from: 'TON', to: 'USDT', amount: '10' });
  });

  it('builds a Telegram share link to the public app URL', () => {
    const url = convert.telegramShareUrl();
    assert.equal(url.startsWith('https://t.me/share/url?'), true);
    assert.equal(url.includes(encodeURIComponent('https://tonportfolio.app')), true);
  });
});

describe('index.html conversion and tracking guards', () => {
  it('keeps the iMe pixel, referral wallet, and 1% fee check', () => {
    assert.match(INDEX, /pixel-v2\.min\.js/);
    assert.match(INDEX, /data-pk="pub_kPa_5EA6u6oMILHyhRe30g"/);
    assert.match(INDEX, /imeads\('new_user'\)/);
    assert.match(INDEX, /const SWAP_FEE_BPS = 100;/);
    assert.match(INDEX, /const SWAP_REFERRAL = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';/);
    assert.match(INDEX, /ime_click_id/);
  });

  it('includes the ad hero, sticky swap, pair chips, and post-swap share button', () => {
    assert.match(INDEX, /id="adHero"/);
    assert.match(INDEX, /Swap TON tokens in seconds/);
    assert.match(INDEX, /Connect wallet &amp; swap/);
    assert.match(INDEX, /Non-custodial • powered by STON.fi • you approve every transaction/);
    assert.match(INDEX, /id="btn-sticky-swap"/);
    assert.match(INDEX, /id="pairChips"/);
    assert.match(INDEX, /data-from="TON" data-to="USDT"/);
    assert.match(INDEX, /data-from="USDT" data-to="TON"/);
    assert.match(INDEX, /data-from="STON" data-to="TON"/);
    assert.match(INDEX, /data-from="NOT" data-to="TON"/);
    assert.match(INDEX, /id="btn-share-swap"/);
    assert.match(INDEX, /js\/convert\.js/);
  });
});
