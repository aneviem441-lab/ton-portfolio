/* Read-only liquidity checks for jettons outside TonAPI's whitelist.
   Works in the browser (window.TonPricing) and in Node tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TonPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STON = 'https://api.ston.fi/v1';
  const TON = '0:' + '0'.repeat(64);
  const USDT = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
  const MIN_LIQUIDITY = 500;
  const MAX_DIFF = 0.10;

  function normalize(address) {
    if (!address) return '';
    const a = String(address).trim();
    const raw = /^(-?\d+):([a-fA-F0-9]{64})$/.exec(a);
    if (raw) return Number(raw[1]) + ':' + raw[2].toLowerCase();
    if (!/^[A-Za-z0-9_+\/-]{48}$/.test(a)) return '';
    try {
      const bytes = atob(a.replace(/-/g, '+').replace(/_/g, '/'));
      if (bytes.length !== 36) return '';
      let crc = 0;
      for (let i = 0; i < 34; i++) {
        crc ^= bytes.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
      }
      if (crc !== ((bytes.charCodeAt(34) << 8) | bytes.charCodeAt(35))) return '';
      let wc = bytes.charCodeAt(1);
      if (wc > 127) wc -= 256;
      let hex = '';
      for (let i = 2; i < 34; i++) hex += bytes.charCodeAt(i).toString(16).padStart(2, '0');
      return wc + ':' + hex;
    } catch (_) { return ''; }
  }

  function positive(v) {
    const n = v == null || v === '' ? NaN : Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function field(obj, key) {
    if (!obj) return null;
    const k = Object.keys(obj).find(x => x.toLowerCase() === String(key).toLowerCase());
    return k ? positive(obj[k]) : null;
  }
  function agree(a, b) {
    return !!positive(a) && !!positive(b) && Math.abs(a - b) / Math.max(a, b) <= MAX_DIFF;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function chunks(list, size) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
  }

  async function resolve(tokens, options) {
    const opts = options || {};
    const currency = String(opts.currency || 'eur').toLowerCase();
    const fetcher = opts.fetch || ((...args) => fetch(...args));
    const cancelled = opts.cancelled || (() => false);
    const results = new Map();

    async function request(url, body, missing) {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (cancelled()) throw new Error('cancelled');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        try {
          const init = { signal: ctrl.signal, headers: { Accept: 'application/json' }, credentials: 'omit' };
          if (body) {
            init.method = 'POST';
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(body);
          }
          const r = await fetcher(url, init);
          if (r.status === 404 && missing) return null;
          if (r.status === 400 && missing) {
            const message = await r.text();
            if (/could not find/i.test(message)) return null;
            throw new Error('API 400');
          }
          if ((r.status === 429 || r.status >= 500) && attempt === 0) {
            clearTimeout(timer);
            await sleep(1300);
            continue;
          }
          if (!r.ok) throw new Error('API ' + r.status);
          return await r.json();
        } finally {
          clearTimeout(timer);
        }
      }
      throw new Error('API unavailable');
    }

    async function parallel(list, worker, limit = 6) {
      let next = 0;
      async function run() {
        while (next < list.length && !cancelled()) {
          const i = next++;
          await worker(list[i], i);
        }
      }
      await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
    }

    const unique = new Map();
    for (const token of tokens) {
      const key = normalize(token.address);
      if (token.verification === 'blacklist') {
        results.set(token.address, { included: false, reason: 'blacklistTonapi' });
      } else if (!key) {
        results.set(token.address, { included: false, reason: 'unavailable' });
      } else if (opts.testnet) {
        results.set(token.address, { included: false, reason: 'testnet' });
      } else if (!unique.has(key)) {
        unique.set(key, Object.assign({}, token, { address: key }));
      }
    }

    const computed = new Map();
    const finish = () => {
      for (const token of tokens) {
        if (results.has(token.address)) continue;
        results.set(token.address, computed.get(normalize(token.address)) || { included: false, reason: 'unavailable' });
      }
      return results;
    };
    if (!unique.size) return finish();

    const pools = new Map();
    const rates = new Map();
    const marketErrors = new Set();
    let batchFailed = false;

    async function loadRates(addresses) {
      const wanted = [...new Set(addresses)].filter(a => a && !rates.has(a));
      for (const [idx, part] of chunks(wanted, 20).entries()) {
        if (idx) await sleep(1100);
        const names = part.map(a => a === TON ? 'ton' : a);
        const currencies = [...new Set(['usd', currency])].join(',');
        try {
          const data = await request('https://tonapi.io/v2/rates?tokens=' + encodeURIComponent(names.join(',')) + '&currencies=' + currencies);
          if (!data || !data.rates) throw new Error('No rates');
          for (const a of part) rates.set(a, null);
          for (const [k, v] of Object.entries(data.rates)) {
            const key = k.toUpperCase() === 'TON' ? TON : normalize(k);
            if (key) rates.set(key, v && v.prices ? v.prices : null);
          }
        } catch (_) {
          for (const a of part) if (!rates.has(a)) rates.set(a, undefined);
        }
      }
    }

    await Promise.all([
      loadRates([TON, USDT]),
      parallel(chunks([...unique.keys()], 20), async part => {
        try {
          const data = await request(STON + '/pools/query', { search_terms: part, limit: 1000 });
          if (!data || !Array.isArray(data.pool_list)) throw new Error('No pools response');
          for (const p of data.pool_list) {
            const id = normalize(p.address);
            if (id) pools.set(id, p);
          }
        } catch (_) { batchFailed = true; }
      }, 2)
    ]);

    const base = {};
    for (const [key, decimals] of [[TON, 9], [USDT, 6]]) {
      const p = rates.get(key);
      base[key] = { decimals, usd: field(p, 'usd'), local: field(p, currency) };
    }

    const markets = new Map();
    function loadMarket(key) {
      if (markets.has(key)) return markets.get(key);
      const promise = (async () => {
        const found = new Map();
        for (const [id, p] of pools) {
          if (normalize(p.token0_address) === key || normalize(p.token1_address) === key) found.set(id, p);
        }
        // Search does not always return every pool; pair lookups do.
        await Promise.all([TON, USDT].map(async quote => {
          if (key === quote) return;
          try {
            const data = await request(STON + '/pools/by_market/' + key + '/' + quote, null, true);
            if (data && !Array.isArray(data.pool_list)) throw new Error('No pools response');
            for (const p of (data && data.pool_list) || []) {
              const id = normalize(p.address);
              if (id) found.set(id, p);
            }
          } catch (_) { marketErrors.add(key); }
        }));
        return [...found.values()];
      })();
      markets.set(key, promise);
      return promise;
    }

    function poolInfo(key, token, p) {
      const t0 = normalize(p.token0_address), t1 = normalize(p.token1_address);
      let idx;
      if (t0 === key) idx = 0;
      else if (t1 === key) idx = 1;
      else return null;
      const quote = idx === 0 ? t1 : t0;
      if (!base[quote]) return { other: true };
      const tags = p.tags || [];
      const type = tags.find(x => x.startsWith('pool:type:'));
      if (p.deprecated) return { inactive: true };
      if (type && type !== 'pool:type:constant_product') return { unsupported: true };
      const dec = token.decimals == null ? 9 : Number(token.decimals);
      if (!Number.isInteger(dec) || dec < 0 || dec > 36) return { invalid: true };
      const tokenReserve = positive(p['reserve' + idx]);
      const quoteReserve = positive(p['reserve' + (1 - idx)]);
      if (!tokenReserve || !quoteReserve) return { liquidity: 0 };
      const q = base[quote];
      if (!q.usd) return { noBase: true };
      const tokenAmount = tokenReserve / Math.pow(10, dec);
      const quoteAmount = quoteReserve / Math.pow(10, q.decimals);
      // Measure liquidity from the trusted TON/USDT side only.
      return { usd: quoteAmount / tokenAmount * q.usd, liquidity: 2 * quoteAmount * q.usd, pool: p, quote };
    }

    const statePromises = new Map();
    function evaluate(token) {
      const key = token.address;
      if (!statePromises.has(key)) statePromises.set(key, evaluateNow(token));
      return statePromises.get(key);
    }

    async function evaluateNow(token) {
      const key = token.address;
      const list = await loadMarket(key);
      const infos = list.map(p => poolInfo(key, token, p)).filter(Boolean);
      const candidates = infos.filter(x => x.liquidity != null && (x.usd || x.liquidity === 0))
        .sort((a, b) => b.liquidity - a.liquidity);
      const best = candidates[0];

      if (!base[TON].usd && !base[USDT].usd) return { included: false, reason: 'unavailable' };
      if (!best || !best.usd || best.liquidity < MIN_LIQUIDITY) {
        if (marketErrors.has(key)) return { included: false, reason: 'unavailable' };
        if (infos.some(x => x.noBase || x.invalid)) return { included: false, reason: 'unavailable' };
        if (best) return { included: false, reason: 'lowLiquidity', liquidity: best.liquidity };
        if (infos.some(x => x.inactive)) return { included: false, reason: 'inactive' };
        if (infos.some(x => x.unsupported)) return { included: false, reason: 'unsupported' };
        if (infos.some(x => x.other)) return { included: false, reason: 'otherPools' };
        if (batchFailed) return { included: false, reason: 'unavailable' };
        return { included: false, reason: 'noPool' };
      }

      let asset;
      try {
        const data = await request(STON + '/assets/' + key, null, true);
        asset = data && data.asset;
      } catch (_) {
        return { included: false, reason: 'unavailable' };
      }
      if (!asset || normalize(asset.contract_address) !== key) return { included: false, reason: 'unavailable' };
      if (asset.blacklisted) return { included: false, reason: 'blacklistSton' };
      if (asset.deprecated) return { included: false, reason: 'inactive' };
      const dec = token.decimals == null ? 9 : Number(token.decimals);
      if (asset.decimals != null && Number(asset.decimals) !== dec) return { included: false, reason: 'disagreement' };
      return { pending: true, best, candidates, asset, token };
    }

    function walletUsd(token) {
      if (!token.prices) return null;
      const usd = field(token.prices, 'usd');
      if (usd) return usd;
      const local = field(token.prices, currency);
      const b = base[TON];
      return local && b.local && b.usd ? local * b.usd / b.local : null;
    }

    function toLocal(usd) {
      for (const k of [TON, USDT]) {
        const b = base[k];
        if (b.local && b.usd) return positive(usd * b.local / b.usd);
      }
      return null;
    }

    function confirm(state) {
      if (!state || !state.pending) return state || { included: false, reason: 'unavailable' };
      const { best, candidates, asset, token } = state;
      const key = token.address;
      const tonapi = field(rates.get(key), 'usd') || walletUsd(token);
      const third = positive(asset.third_party_usd_price ?? asset.third_party_price_usd);
      const ston = positive(asset.dex_usd_price ?? asset.dex_price_usd);
      for (const other of [tonapi, third, ston]) {
        if (other && !agree(best.usd, other)) return { included: false, reason: 'disagreement' };
      }

      const confirmedBy = [];
      if (tonapi) confirmedBy.push('TonAPI');
      if (third) confirmedBy.push('STON.fi (external)');
      if (!confirmedBy.length) {
        const other = candidates.slice(1).filter(x => x.liquidity >= MIN_LIQUIDITY && x.usd);
        if (other.length && other.every(x => agree(best.usd, x.usd))) confirmedBy.push('STON.fi (second pool)');
        else if (other.length) return { included: false, reason: 'disagreement' };
      }
      if (!confirmedBy.length) {
        return { included: false, reason: rates.get(key) === undefined ? 'unavailable' : 'unconfirmed', liquidity: best.liquidity };
      }
      const local = toLocal(best.usd);
      if (!local) return { included: false, reason: 'unavailable' };
      return {
        included: true, usd: best.usd, price: local,
        liquidity: best.liquidity, source: 'STON.fi',
        confirmedBy, pool: normalize(best.pool.address)
      };
    }

    const lpTokens = [...unique.values()].filter(token => pools.has(token.address));
    const regular = [...unique.values()].filter(token => !pools.has(token.address));
    const states = new Map();

    await parallel(regular, async token => {
      states.set(token.address, await evaluate(token));
    });

    async function component(key) {
      if (base[key]) {
        return base[key].usd
          ? { included: true, usd: base[key].usd, decimals: base[key].decimals }
          : { included: false, reason: 'unavailable' };
      }
      let state = states.get(key);
      if (!state) {
        let asset;
        try {
          const data = await request(STON + '/assets/' + key, null, true);
          asset = data && data.asset;
        } catch (_) { return { included: false, reason: 'unavailable' }; }
        if (!asset) return { included: false, reason: 'unavailable' };
        if (asset.blacklisted) return { included: false, reason: 'blacklistSton' };
        state = await evaluate({ address: key, decimals: asset.decimals });
        states.set(key, state);
      }
      return { component: true, key, decimals: state.token ? (state.token.decimals == null ? 9 : Number(state.token.decimals)) : 9 };
    }

    const lpData = new Map();
    await parallel(lpTokens, async token => {
      const p = pools.get(token.address);
      if (p.deprecated) {
        computed.set(token.address, { included: false, reason: 'inactive' });
        return;
      }
      let liquidity = Number(p.lp_total_supply_usd) || 0;
      let trusted = 0;
      let hasBase = false;
      for (const i of [0, 1]) {
        const k = normalize(p['token' + i + '_address']);
        if (base[k] && base[k].usd) {
          hasBase = true;
          trusted += 2 * (positive(p['reserve' + i]) || 0) / Math.pow(10, base[k].decimals) * base[k].usd;
        }
      }
      if (hasBase) liquidity = trusted;
      if (liquidity < MIN_LIQUIDITY) {
        computed.set(token.address, { included: false, reason: 'lowLiquidity', liquidity });
        return;
      }
      const components = await Promise.all([0, 1].map(i => component(normalize(p['token' + i + '_address']))));
      lpData.set(token.address, { p, components });
    }, 3);

    const needed = [...states.entries()].filter(([, s]) => s && s.pending).map(([k]) => k).filter(k => !rates.has(k));
    if (needed.length && !cancelled()) {
      await sleep(1100);
      await loadRates(needed);
    }

    for (const token of regular) computed.set(token.address, confirm(states.get(token.address)));

    for (const [key, lp] of lpData) {
      const token = unique.get(key);
      const p = lp.p;
      const values = lp.components.map(c => c.component
        ? Object.assign({}, confirm(states.get(c.key)), { decimals: c.decimals })
        : c);
      const failed = values.find(v => !v.included);
      if (failed) {
        computed.set(key, { included: false, reason: failed.reason || 'unavailable' });
        continue;
      }
      const totalUsd = values.reduce((sum, v, i) => sum + (Number(p['reserve' + i]) || 0) / Math.pow(10, v.decimals) * v.usd, 0);
      const supply = positive(p.lp_total_supply);
      const dec = token.decimals == null ? 9 : Number(token.decimals);
      if (!supply || !positive(totalUsd)) { computed.set(key, { included: false, reason: 'unavailable' }); continue; }
      if (totalUsd < MIN_LIQUIDITY) {
        computed.set(key, { included: false, reason: 'lowLiquidity', liquidity: totalUsd });
        continue;
      }
      const usd = totalUsd / supply * Math.pow(10, dec);
      const stonLp = positive(p.lp_price_usd);
      const tonapi = walletUsd(token);
      if ((stonLp && !agree(usd, stonLp)) || (tonapi && !agree(usd, tonapi))) {
        computed.set(key, { included: false, reason: 'disagreement' });
        continue;
      }
      if (!stonLp && !tonapi) { computed.set(key, { included: false, reason: 'unconfirmed' }); continue; }
      const local = toLocal(usd);
      if (!local) { computed.set(key, { included: false, reason: 'unavailable' }); continue; }
      computed.set(key, {
        included: true, usd, price: local, liquidity: totalUsd, source: 'STON.fi',
        confirmedBy: tonapi ? ['TonAPI'] : ['STON.fi LP'], pool: key, lp: true
      });
    }
    return finish();
  }

  function text(lang, key, vars) {
    const table = TEXT[lang] || TEXT.en;
    let s = table[key] != null ? table[key] : TEXT.en[key];
    if (s == null) s = table.unavailable || TEXT.en.unavailable;
    for (const [k, v] of Object.entries(vars || {})) s = s.split('{' + k + '}').join(String(v));
    return s;
  }

  const TEXT = {
  "sk": {
    "source": "overené cez STON.fi",
    "sourceDetail": "Likvidita {liquidity} USD · zhoda cien: {sources}",
    "included": "Do súčtu sú započítané aj tokeny overené podľa likvidity na STON.fi: {n}.",
    "checking": "Overujem ceny tokenov na STON.fi…",
    "title": "Tokeny nezapočítané do súčtu ({n})",
    "intro": "Cenu považujeme za spoľahlivú, ak má token na STON.fi pool s TON alebo USDT s likviditou aspoň 500 USD a cenové zdroje sa zhodujú.",
    "link": "Zobraziť tieto tokeny",
    "blacklistTonapi": "Na čiernej listine TonAPI – označený ako podvodný.",
    "blacklistSton": "Na čiernej listine STON.fi.",
    "noPool": "Na STON.fi sa nenašiel žiadny pool.",
    "otherPools": "Na STON.fi nemá pool priamo s TON ani USDT.",
    "lowLiquidity": "Príliš nízka likvidita na STON.fi: {liquidity} USD (minimum 500 USD).",
    "disagreement": "Cenové zdroje sa nezhodujú.",
    "unconfirmed": "Cenu z STON.fi nepotvrdzuje druhý cenový zdroj.",
    "unavailable": "Cenu sa teraz nepodarilo overiť. Skúste obnoviť zostatok.",
    "inactive": "Token alebo jeho pool už nie je na STON.fi aktívny.",
    "unsupported": "Typ poolu sa nepodporuje pri overovaní ceny.",
    "testnet": "V testovacej sieti sa ceny z STON.fi neoverujú.",
    "pending": "Overujem…"
  },
  "en": {
    "source": "verified via STON.fi",
    "sourceDetail": "Liquidity {liquidity} USD · matching prices: {sources}",
    "included": "The total includes tokens verified by liquidity on STON.fi: {n}.",
    "checking": "Checking token prices on STON.fi…",
    "title": "Tokens excluded from the total ({n})",
    "intro": "A price is considered reliable when the token has a STON.fi pool with TON or USDT and at least 500 USD of liquidity, and the price sources agree.",
    "link": "View these tokens",
    "blacklistTonapi": "Blacklisted by TonAPI as a scam.",
    "blacklistSton": "Blacklisted by STON.fi.",
    "noPool": "No pool found on STON.fi.",
    "otherPools": "No direct pool with TON or USDT on STON.fi.",
    "lowLiquidity": "Liquidity on STON.fi is too low: {liquidity} USD (minimum 500 USD).",
    "disagreement": "Price sources disagree.",
    "unconfirmed": "The STON.fi price is not confirmed by a second price source.",
    "unavailable": "The price could not be checked right now. Try refreshing the balance.",
    "inactive": "The token or its pool is no longer active on STON.fi.",
    "unsupported": "This pool type is not supported for price verification.",
    "testnet": "STON.fi prices are not checked on testnet.",
    "pending": "Checking…"
  },
  "ru": {
    "source": "проверено через STON.fi",
    "sourceDetail": "Ликвидность {liquidity} USD · совпадение цен: {sources}",
    "included": "В сумму включены токены, проверенные по ликвидности на STON.fi: {n}.",
    "checking": "Проверяем цены токенов на STON.fi…",
    "title": "Токены, не включённые в сумму ({n})",
    "intro": "Цена считается надёжной, если у токена есть пул на STON.fi с TON или USDT с ликвидностью не менее 500 USD и источники цен совпадают.",
    "link": "Показать эти токены",
    "blacklistTonapi": "В чёрном списке TonAPI как мошеннический токен.",
    "blacklistSton": "В чёрном списке STON.fi.",
    "noPool": "На STON.fi пул не найден.",
    "otherPools": "На STON.fi нет прямого пула с TON или USDT.",
    "lowLiquidity": "Слишком низкая ликвидность на STON.fi: {liquidity} USD (минимум 500 USD).",
    "disagreement": "Источники цен расходятся.",
    "unconfirmed": "Цена STON.fi не подтверждена вторым источником.",
    "unavailable": "Сейчас не удалось проверить цену. Попробуйте обновить баланс.",
    "inactive": "Токен или его пул больше не активен на STON.fi.",
    "unsupported": "Этот тип пула не поддерживается для проверки цены.",
    "testnet": "В тестовой сети цены STON.fi не проверяются.",
    "pending": "Проверяем…"
  }
};
  return { resolve, normalize, text, MIN_LIQUIDITY, MAX_DIFF };
});
