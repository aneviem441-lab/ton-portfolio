import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { createInterface } from 'readline';
import { fileURLToPath } from 'url';

const script = fileURLToPath(new URL('./liteserver.py', import.meta.url));

function pythonPath() {
  const candidates = [
    process.env.TON_LITESERVER_PYTHON,
    process.env.PASS_LEDGER ? path.join(path.dirname(process.env.PASS_LEDGER), 'venv', 'bin', 'python') : null,
    fileURLToPath(new URL('../.venv/bin/python', import.meta.url)),
    '/opt/ton-liteserver/bin/python'
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || 'python3';
}

export function createLiteserver({ timeoutMs = 30000, logger = console, python = pythonPath() } = {}) {
  let child = null;
  let pending = null;
  let queue = Promise.resolve();
  let closed = false;

  function stop(error = new Error('liteserver stopped')) {
    const c = child;
    child = null;
    if (pending) {
      const p = pending;
      pending = null;
      clearTimeout(p.timer);
      p.reject(error);
    }
    if (c) {
      try { c.stdin.end(); } catch {}
      const timer = setTimeout(() => { if (c.exitCode === null) c.kill('SIGKILL'); }, 1000);
      timer.unref();
      c.once('exit', () => clearTimeout(timer));
    }
  }

  function start() {
    if (child) return child;
    // The bridge only reads public chain data; do not pass application secrets to it.
    const env = {};
    for (const k of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'PYTHONPATH']) {
      if (process.env[k] !== undefined) env[k] = process.env[k];
    }
    env.PYTHONDONTWRITEBYTECODE = '1';
    const c = spawn(python, ['-u', script], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    child = c;
    const lines = createInterface({ input: c.stdout });
    lines.on('line', (line) => {
      if (child !== c || !pending) return;
      const p = pending;
      pending = null;
      clearTimeout(p.timer);
      try {
        const response = JSON.parse(line);
        if (response.ok) p.resolve(response.result);
        else p.reject(new Error(response.error || 'liteserver error'));
      } catch (e) {
        p.reject(e);
        stop(e);
      }
    });
    const errors = createInterface({ input: c.stderr });
    errors.on('line', (line) => { if (line) logger.warn(line.slice(0, 500)); });
    const fail = (e) => { if (child === c) stop(e); };
    c.on('error', fail);
    c.stdin.on('error', fail);
    c.on('exit', (code, signal) => fail(new Error('liteserver exited (' + (code ?? signal) + ')')));
    return c;
  }

  function request(body) {
    const task = queue.then(() => new Promise((resolve, reject) => {
      if (closed) { reject(new Error('liteserver closed')); return; }
      const c = start();
      const timer = setTimeout(() => stop(new Error('liteserver request timed out')), timeoutMs);
      pending = { resolve, reject, timer };
      c.stdin.write(JSON.stringify(body) + '\n');
    }));
    queue = task.catch(() => {});
    return task;
  }

  return {
    request,
    close() {
      closed = true;
      stop();
    }
  };
}

export async function decodeTransaction(encoded, account) {
  const core = await import('@ton/core');
  const c = typeof core.loadTransaction === 'function' ? core : core.default;
  const { Address, Cell, loadTransaction } = c;
  const cell = Cell.fromBoc(Buffer.from(encoded, 'base64'))[0];
  const tx = loadTransaction(cell.beginParse());
  const owner = Address.parse(account);
  if (tx.address !== BigInt('0x' + owner.hash.toString('hex'))) throw new Error('transaction belongs to another account');
  const addr = (a) => a && typeof a.toRawString === 'function' ? { address: a.toRawString() } : null;
  const message = (m) => {
    if (!m) return null;
    const info = m.info;
    if (info.type === 'internal') {
      return {
        msg_type: 'int_msg',
        source: addr(info.src),
        destination: addr(info.dest),
        value: info.value.coins.toString(),
        bounced: !!info.bounced,
        raw_body: m.body.toBoc().toString('hex')
      };
    }
    return {
      msg_type: info.type === 'external-in' ? 'ext_in_msg' : 'ext_out_msg',
      source: addr(info.src),
      destination: addr(info.dest),
      value: '0',
      bounced: false,
      raw_body: m.body.toBoc().toString('hex')
    };
  };
  const d = tx.description;
  const aborted = !!d.aborted;
  const compute = d.computePhase;
  const computeFailed = compute && compute.type === 'vm' && !compute.success;
  const actionFailed = d.actionPhase && !d.actionPhase.success;
  return {
    hash: cell.hash().toString('hex'),
    lt: tx.lt.toString(),
    utime: tx.now,
    success: d.type === 'generic' && !aborted && !computeFailed && !actionFailed,
    aborted,
    in_msg: message(tx.inMessage),
    out_msgs: tx.outMessages.values().map(message)
  };
}
