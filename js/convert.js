/* Conversion helpers for TON Portfolio.
   Works in the browser (window.TonConvert) and in Node tests (module.exports). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TonConvert = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const CLICK_KEY = 'ime_click_id';
  const SHARE_URL = 'https://tonportfolio.app';
  const SHARE_TEXT = 'TON Portfolio';
  const AD_SWAP = { from: 'TON', to: 'USDT', amount: '10' };
  const POPULAR_PAIRS = [
    { from: 'TON', to: 'USDT', label: 'TON→USDT' },
    { from: 'USDT', to: 'TON', label: 'USDT→TON' },
    { from: 'STON', to: 'TON', label: 'STON→TON' },
    { from: 'NOT', to: 'TON', label: 'NOT→TON' }
  ];

  function paramsOf(search) {
    const raw = String(search || '');
    return new URLSearchParams(raw.charAt(0) === '?' ? raw.slice(1) : raw);
  }

  function clickIdFromSearch(search) {
    const id = paramsOf(search).get('click_id');
    return id ? String(id) : '';
  }

  function isAdTraffic(search) {
    const p = paramsOf(search);
    if (p.get('click_id')) return true;
    if (String(p.get('utm_source') || '').toLowerCase() === 'ime') return true;
    if (p.get('ref') === 'ad') return true;
    return false;
  }

  function readStoredClickId(storage) {
    try {
      const id = storage && storage.getItem(CLICK_KEY);
      return id ? String(id) : '';
    } catch (_) {
      return '';
    }
  }

  function persistClickId(search, storage) {
    const fromUrl = clickIdFromSearch(search);
    if (fromUrl) {
      try { storage.setItem(CLICK_KEY, fromUrl); } catch (_) {}
      return fromUrl;
    }
    return readStoredClickId(storage);
  }

  function hrefWithClickId(href, clickId) {
    if (!clickId) return href;
    const u = new URL(href, SHARE_URL + '/');
    if (!u.searchParams.get('click_id')) u.searchParams.set('click_id', clickId);
    return u.pathname + u.search + u.hash;
  }

  function telegramShareUrl() {
    return 'https://t.me/share/url?url=' + encodeURIComponent(SHARE_URL) +
      '&text=' + encodeURIComponent(SHARE_TEXT);
  }

  return {
    CLICK_KEY,
    SHARE_URL,
    SHARE_TEXT,
    AD_SWAP,
    POPULAR_PAIRS,
    clickIdFromSearch,
    isAdTraffic,
    readStoredClickId,
    persistClickId,
    hrefWithClickId,
    telegramShareUrl
  };
});
