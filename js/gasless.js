/* Gasless USDt helpers for TON Portfolio.
   Works in the browser (window.TonGasless) and in Node tests (module.exports).
   Cell encoding needs @ton/core, supplied as TonCore / require('@ton/core'). */
(function (root, factory) {
  const core = (typeof module === 'object' && module.exports)
    ? require('@ton/core')
    : null;
  const api = factory(core);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TonGasless = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (nodeCore) {
  'use strict';

  const USDT_MASTER = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';
  const USDT_MASTER_RAW = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe';
  const USDT_DECIMALS = 6;
  const FEE_WALLET = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';
  const SERVICE_FEE_USDT = '0.25';
  const JETTON_TRANSFER_OP = 0xf8a7ea5;
  const JETTON_SEND_TON = '50000000'; // 0.05 TON attached to each jetton transfer
  const W5_CODE_HASH = '20834b7b72b112147e1b2fb457b84e74d1a30f04f737d4f62a668e9552d2b72f';
  const W5_INTERFACES = ['wallet_v5r1', 'wallet_v5_r1', 'wallet_v5'];

  function core() {
    if (nodeCore) return nodeCore;
    if (typeof globalThis !== 'undefined' && globalThis.TonCore) return globalThis.TonCore;
    throw new Error('TON core library is not loaded');
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function hexToBytes(hex) {
    const clean = String(hex || '').replace(/^0x/i, '').trim();
    if (!clean || clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) {
      throw new Error('invalid hex');
    }
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    return out;
  }

  function looksLikeHexBoc(value) {
    const s = String(value || '').replace(/^0x/i, '');
    return s.length >= 8 && s.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(s) && s.slice(0, 8).toLowerCase() === 'b5ee9c72';
  }

  function looksLikeBase64Boc(value) {
    try {
      const bytes = base64ToBytes(String(value || '').trim());
      return bytes.length >= 4 && bytes[0] === 0xb5 && bytes[1] === 0xee && bytes[2] === 0x9c && bytes[3] === 0x72;
    } catch (_) {
      return false;
    }
  }

  function bocToBase64(value) {
    if (value == null || value === '') return '';
    const s = String(value).trim();
    if (looksLikeHexBoc(s)) return bytesToBase64(hexToBytes(s));
    return s;
  }

  function bocToHex(value) {
    if (value == null || value === '') return '';
    const s = String(value).trim();
    if (looksLikeHexBoc(s)) return s.replace(/^0x/i, '').toLowerCase();
    const bytes = base64ToBytes(s);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
  }

  function validAddress(a) {
    const s = String(a || '').trim();
    return /^[A-Za-z0-9_-]{48}$/.test(s) || /^-?\d:[0-9a-fA-F]{64}$/.test(s);
  }

  function parseAddress(a) {
    const s = String(a || '').trim();
    if (!validAddress(s)) throw new Error('invalid address');
    try {
      return core().Address.parse(s);
    } catch (_) {
      throw new Error('invalid address');
    }
  }

  function addressesEqual(a, b) {
    try {
      return parseAddress(a).equals(parseAddress(b));
    } catch (_) {
      return false;
    }
  }

  function parseUnits(amountStr, decimals) {
    const s = String(amountStr == null ? '' : amountStr).trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('bad amount');
    const [intPart, fracPart = ''] = s.split('.');
    if (fracPart.length > decimals) throw new Error('too many decimals');
    const scale = 10n ** BigInt(decimals);
    return BigInt(intPart) * scale + BigInt((fracPart + '0'.repeat(decimals)).slice(0, decimals) || '0');
  }

  function formatUnits(units, decimals, maxFrac) {
    const n = typeof units === 'bigint' ? units : BigInt(units);
    const neg = n < 0n;
    const v = neg ? -n : n;
    const scale = 10n ** BigInt(decimals);
    const whole = v / scale;
    let frac = (v % scale).toString().padStart(decimals, '0');
    if (maxFrac != null) frac = frac.slice(0, maxFrac);
    frac = frac.replace(/0+$/, '');
    return (neg ? '-' : '') + whole.toString() + (frac ? '.' + frac : '');
  }

  function parseUsdt(amountStr) {
    return parseUnits(amountStr, USDT_DECIMALS);
  }

  function formatUsdt(units) {
    return formatUnits(units, USDT_DECIMALS, 6);
  }

  function serviceFeeUnits(feeStr) {
    return parseUsdt(feeStr == null ? SERVICE_FEE_USDT : feeStr);
  }

  function commissionUnits(commission) {
    if (commission == null || commission === '') return 0n;
    const s = String(commission).trim();
    if (!/^\d+$/.test(s)) throw new Error('bad commission');
    return BigInt(s);
  }

  function quoteTotals(opts) {
    const amount = typeof opts.amount === 'bigint' ? opts.amount : parseUsdt(opts.amount);
    const serviceFee = opts.serviceFee == null ? serviceFeeUnits() : (typeof opts.serviceFee === 'bigint' ? opts.serviceFee : parseUsdt(opts.serviceFee));
    const networkFee = commissionUnits(opts.networkFee || 0);
    const feeNetworkFee = commissionUnits(opts.feeNetworkFee || 0);
    if (amount <= 0n) throw new Error('bad amount');
    const total = amount + serviceFee + networkFee + feeNetworkFee;
    return {
      amount,
      serviceFee,
      networkFee,
      feeNetworkFee,
      total,
      recipientGets: amount
    };
  }

  function hasEnoughUsdt(balance, totals) {
    const bal = typeof balance === 'bigint' ? balance : BigInt(balance || 0);
    return bal >= totals.total;
  }

  function isW5Interface(interfaces) {
    const list = Array.isArray(interfaces) ? interfaces : [];
    return list.some((item) => W5_INTERFACES.indexOf(String(item || '').toLowerCase()) !== -1);
  }

  function isW5CodeHash(hash) {
    return String(hash || '').toLowerCase().replace(/^0x/, '') === W5_CODE_HASH;
  }

  function detectW5FromAccount(account) {
    if (!account) return { known: false, isW5: false, version: null };
    if (isW5Interface(account.interfaces)) return { known: true, isW5: true, version: 'wallet_v5r1' };
    const ifaces = Array.isArray(account.interfaces) ? account.interfaces : [];
    const walletIface = ifaces.find((item) => /^wallet_/i.test(String(item || '')));
    if (walletIface) return { known: true, isW5: false, version: String(walletIface) };
    if (account.status === 'nonexist' || account.status === 'uninit') {
      return { known: false, isW5: false, version: null };
    }
    return { known: false, isW5: false, version: null };
  }

  function detectW5FromStateInit(stateInitBoc) {
    if (!stateInitBoc) return { known: false, isW5: false, version: null };
    try {
      const { Cell, loadStateInit } = core();
      const cell = Cell.fromBase64(bocToBase64(stateInitBoc));
      const init = loadStateInit(cell.beginParse());
      if (!init || !init.code) return { known: false, isW5: false, version: null };
      const hash = init.code.hash().toString('hex');
      if (isW5CodeHash(hash)) return { known: true, isW5: true, version: 'wallet_v5r1' };
      return { known: true, isW5: false, version: 'unknown' };
    } catch (_) {
      return { known: false, isW5: false, version: null };
    }
  }

  function buildJettonTransferBody(opts) {
    const { beginCell } = core();
    const amount = typeof opts.amount === 'bigint' ? opts.amount : parseUsdt(opts.amount);
    if (amount <= 0n) throw new Error('bad amount');
    const destination = parseAddress(opts.destination);
    const response = parseAddress(opts.responseDestination);
    const builder = beginCell()
      .storeUint(JETTON_TRANSFER_OP, 32)
      .storeUint(opts.queryId != null ? BigInt(opts.queryId) : 0n, 64)
      .storeCoins(amount)
      .storeAddress(destination)
      .storeAddress(response)
      .storeBit(false)
      .storeCoins(opts.forwardTon != null ? BigInt(opts.forwardTon) : 1n);
    if (opts.forwardPayload) builder.storeBit(true).storeRef(opts.forwardPayload);
    else builder.storeBit(false);
    return builder.endCell();
  }

  function buildJettonTransferMessage(opts) {
    const { beginCell, internal, storeMessageRelaxed, toNano } = core();
    const jettonWallet = parseAddress(opts.jettonWallet);
    const body = opts.body || buildJettonTransferBody(opts);
    const value = opts.attachTon != null ? BigInt(opts.attachTon) : toNano('0.05');
    const message = internal({
      to: jettonWallet,
      bounce: true,
      value,
      body
    });
    const cell = beginCell().storeWritable(storeMessageRelaxed(message)).endCell();
    return {
      cell,
      bocHex: cell.toBoc().toString('hex'),
      bocBase64: cell.toBoc().toString('base64'),
      tonConnect: {
        address: jettonWallet.toRawString(),
        amount: value.toString(),
        payload: cell.toBoc().toString('base64')
      }
    };
  }

  function normalizeEstimate(raw, nowSec) {
    if (!raw || typeof raw !== 'object') throw new Error('empty estimate');
    if (raw.error) throw new Error(String(raw.error));
    const commission = commissionUnits(raw.commission);
    const validUntil = Number(raw.valid_until);
    if (!Number.isFinite(validUntil) || validUntil <= 0) throw new Error('estimate missing valid_until');
    const now = nowSec != null ? nowSec : Math.floor(Date.now() / 1000);
    if (validUntil <= now) throw new Error('estimate expired');
    const messages = Array.isArray(raw.messages) ? raw.messages : [];
    if (!messages.length) throw new Error('estimate missing messages');
    const tonMessages = messages.map((msg, idx) => {
      if (!msg || !msg.address || msg.amount == null) throw new Error('estimate message ' + idx + ' is incomplete');
      const out = {
        address: String(msg.address),
        amount: String(msg.amount)
      };
      if (msg.payload) out.payload = bocToBase64(msg.payload);
      if (msg.stateInit) out.stateInit = bocToBase64(msg.stateInit);
      return out;
    });
    return {
      protocol: raw.protocol_name || 'gasless',
      relayAddress: raw.relay_address || '',
      commission,
      commissionUsdt: formatUsdt(commission),
      validUntil,
      from: raw.from || '',
      messages: tonMessages,
      raw
    };
  }

  function wrapInternalBoc(internalBoc) {
    const { Cell, beginCell, storeMessage, loadMessageRelaxed, Address } = core();
    const parsed = loadMessageRelaxed(Cell.fromBase64(bocToBase64(internalBoc)).beginParse());
    const dest = parsed.info && parsed.info.dest;
    if (!dest) throw new Error('signed message has no destination');
    const ext = beginCell()
      .storeWritable(storeMessage({
        info: {
          type: 'external-in',
          dest: dest instanceof Address ? dest : parseAddress(String(dest)),
          importFee: 0n
        },
        init: parsed.init || undefined,
        body: parsed.body
      }))
      .endCell();
    return {
      bocHex: ext.toBoc().toString('hex'),
      bocBase64: ext.toBoc().toString('base64')
    };
  }

  function extractSignedBody(internalBoc) {
    const { Cell, loadMessageRelaxed } = core();
    const parsed = loadMessageRelaxed(Cell.fromBase64(bocToBase64(internalBoc)).beginParse());
    const dest = parsed.info && parsed.info.dest;
    if (!dest || !parsed.body) throw new Error('signed message is incomplete');
    return {
      destination: dest.toRawString(),
      bodyBocHex: parsed.body.toBoc().toString('hex'),
      bodyBocBase64: parsed.body.toBoc().toString('base64'),
      init: parsed.init || null
    };
  }

  function defaultConfig() {
    return {
      usdtMaster: USDT_MASTER,
      usdtMasterRaw: USDT_MASTER_RAW,
      feeWallet: FEE_WALLET,
      serviceFeeUsdt: SERVICE_FEE_USDT,
      relayerUrl: ''
    };
  }

  return {
    USDT_MASTER,
    USDT_MASTER_RAW,
    USDT_DECIMALS,
    FEE_WALLET,
    SERVICE_FEE_USDT,
    JETTON_TRANSFER_OP,
    JETTON_SEND_TON,
    W5_CODE_HASH,
    validAddress,
    parseAddress,
    addressesEqual,
    parseUnits,
    formatUnits,
    parseUsdt,
    formatUsdt,
    serviceFeeUnits,
    commissionUnits,
    quoteTotals,
    hasEnoughUsdt,
    isW5Interface,
    isW5CodeHash,
    detectW5FromAccount,
    detectW5FromStateInit,
    buildJettonTransferBody,
    buildJettonTransferMessage,
    normalizeEstimate,
    wrapInternalBoc,
    extractSignedBody,
    bocToBase64,
    bocToHex,
    looksLikeBase64Boc,
    defaultConfig
  };
});
