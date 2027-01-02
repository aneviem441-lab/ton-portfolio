const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const OWNER = 'UQA_TtrfVDBciAkZFFEeflzRKDnKJIWpWV6Xwf_MoizIhcfq';

test('liteserver transaction data is decoded and checked against its account', async () => {
  const { decodeTransaction } = await import('../scripts/liteserver.mjs');
  const { paymentFromTransaction, unprocessed } = await import('../scripts/mint-passes.mjs');
  const fixture = require('./fixtures/liteserver-payment.json');
  const tx = await decodeTransaction(fixture.transaction, OWNER);
  assert.equal(tx.hash, '947ec0641a417dc1b7fdb0f21dd0fdfd12cf34972bf904f9bde5024ef9a0f068');
  const payment = paymentFromTransaction(tx);
  assert.equal(payment.comment, 'tppass-b44487c2823a');
  assert.equal(payment.amount, '1000000000');
  assert.equal(unprocessed([payment], { minted: [{ ...payment }] }).length, 0);
  assert.equal(unprocessed([payment], { minted: [] }).length, 1);
  await assert.rejects(() => decodeTransaction(fixture.transaction, 'EQBT8plqZAxKfWWyY2M8cbwuLIru4EjfL5tppJCKc2_5L6Po'));
});

test('a missing liteserver process rejects instead of hanging', async () => {
  const { createLiteserver } = await import('../scripts/liteserver.mjs');
  const client = createLiteserver({ python: '/nonexistent/python', timeoutMs: 1000, logger: { warn() {} } });
  try {
    await assert.rejects(() => client.request({ op: 'account', address: OWNER }));
  } finally {
    client.close();
  }
});

test('Python liteserver retries and rate limiting', (t) => {
  const local = process.env.TON_LITESERVER_PYTHON || '/workspace/pass-minter/venv/bin/python';
  const python = fs.existsSync(local) ? local : 'python3';
  const r = spawnSync(python, [path.join(__dirname, 'test_liteserver.py')], { encoding: 'utf8' });
  if (r.error && r.error.code === 'ENOENT') { t.skip('python3 is not installed'); return; }
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
