/* Profile helpers for TON Portfolio.
   Works in the browser (window.TonProfile) and in Node tests (module.exports). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TonProfile = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const APP_API = 'https://api.tonportfolio.app';
  const SESSION_KEY = 'tc_profile_session';
  const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
  const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

  function apiRoot() {
    return APP_API.replace(/\/$/, '');
  }

  function readSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.token || !parsed.wallet) return null;
      if (parsed.expiresAt && parsed.expiresAt * 1000 <= Date.now()) return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function writeSession(session) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (_) {}
  }

  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
  }

  function avatarOk(file) {
    if (!file) return 'missing';
    if (AVATAR_TYPES.indexOf(file.type) === -1) return 'type';
    if (file.size > MAX_AVATAR_BYTES) return 'size';
    return '';
  }

  return {
    APP_API,
    apiRoot,
    readSession,
    writeSession,
    clearSession,
    avatarOk,
    MAX_AVATAR_BYTES,
    AVATAR_TYPES
  };
});
