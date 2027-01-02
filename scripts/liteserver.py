#!/usr/bin/env python3
# Read-only TON liteserver bridge. Node sends one JSON request per stdin line.
import sys, os, json, asyncio, time, base64, random, logging, urllib.request
from collections import deque
from pathlib import Path

CONFIG_URL = 'https://ton.org/global.config.json'
SNAPSHOT = Path(__file__).with_name('ton-global.config.json')

# TON common/errorcode.h: failure 601, error 602, notready 651, timeout 652, cancelled 653.
RATE_LIMITS = {228, 429, 5556}
NO_RETRY = {400, 403}


def retry_policy(error, attempt):
    """Return (retry, seconds to wait) for a liteserver error."""
    code = getattr(error, 'code', None)
    if code in RATE_LIMITS:
        return True, min(8.0, 1.0 * (2 ** attempt))
    if code in (-400, 400):
        # Node may no longer retain the history; another server can still have it.
        return True, 0.2
    if code == 403:
        return True, 0.2
    if code in (5555, 500, 501, 502, 503, 504, 601, 602, 651, 652, 653):
        return True, min(4.0, 0.4 * (2 ** attempt))
    if code is not None and code >= 500 and code <= 599:
        return True, min(4.0, 0.4 * (2 ** attempt))
    if code is not None:
        return True, min(4.0, 0.5 * (2 ** attempt))
    return True, min(4.0, 0.4 * (2 ** attempt))


def log(message):
    print('[liteserver] ' + message, file=sys.stderr, flush=True)


class RateLimiter:
    def __init__(self, limit=40, window=10.0):
        self.limit = limit
        self.window = window
        self.times = deque()
        self.lock = asyncio.Lock()
        self.paused_until = 0.0

    def pause(self, seconds):
        self.paused_until = max(self.paused_until, time.monotonic() + seconds)

    async def acquire(self):
        async with self.lock:
            while True:
                now = time.monotonic()
                while self.times and now - self.times[0] >= self.window:
                    self.times.popleft()
                wait = self.paused_until - now
                if len(self.times) >= self.limit:
                    wait = max(wait, self.window - (now - self.times[0]))
                if self.times:
                    wait = max(wait, 0.05 - (now - self.times[-1]))
                if wait <= 0:
                    self.times.append(now)
                    return
                await asyncio.sleep(wait)


def validate_config(config):
    if not isinstance(config, dict) or not isinstance(config.get('liteservers'), list) or len(config['liteservers']) < 2:
        raise ValueError('invalid TON mainnet config')
    if not isinstance(config.get('validator'), dict):
        raise ValueError('TON config has no validator section')
    for server in config['liteservers']:
        if not isinstance(server.get('ip'), int) or not isinstance(server.get('port'), int):
            raise ValueError('invalid liteserver address')
        if len(base64.b64decode(server['id']['key'], validate=True)) != 32:
            raise ValueError('invalid liteserver public key')
    return config


def load_config():
    try:
        req = urllib.request.Request(CONFIG_URL, headers={'User-Agent': 'TON-Portfolio/1.0'})
        with urllib.request.urlopen(req, timeout=5) as r:
            return validate_config(json.load(r))
    except Exception as e:
        log('config download failed, using saved ton.org config: ' + type(e).__name__)
        return validate_config(json.loads(SNAPSHOT.read_text()))


def boc(cell):
    return base64.b64encode(cell.to_boc(hash_crc32=True)).decode()


def account_json(account):
    if account is None:
        return {'status': 'nonexist', 'balance': '0', 'code': None, 'data': None}
    st = account.storage.state
    state_init = getattr(st, 'state_init', None)
    if state_init is not None:
        status = 'active'
    else:
        kind = str(getattr(st, 'type_', '')).lower()
        status = 'frozen' if 'frozen' in kind else 'uninit'
    return {
        'status': status,
        'balance': str(account.storage.balance.grams),
        'code': boc(state_init.code) if state_init is not None and state_init.code is not None else None,
        'data': boc(state_init.data) if state_init is not None and state_init.data is not None else None,
    }


class Bridge:
    def __init__(self):
        self.config = None
        self.config_at = 0
        self.balancer = None
        self.order = []
        self.cursor = 0
        self.limiter = RateLimiter()

    async def close(self):
        b, self.balancer = self.balancer, None
        if b is not None:
            checker = getattr(b, '_checker', None)
            if checker is not None:
                checker.cancel()
                try:
                    await checker
                except (asyncio.CancelledError, Exception):
                    pass
            for peer in b._peers:
                try:
                    await asyncio.wait_for(peer.close(), 2)
                except (asyncio.CancelledError, Exception):
                    pass

    async def connect(self):
        from pytoniq import LiteBalancer
        if self.config is None or time.monotonic() - self.config_at > 3600:
            self.config = await asyncio.to_thread(load_config)
            self.config_at = time.monotonic()
            self.order = list(range(len(self.config['liteservers'])))
            random.shuffle(self.order)
            self.cursor = 0
        servers = self.config['liteservers']
        for _ in range(3):
            chosen = []
            for _ in range(min(3, len(servers))):
                chosen.append(servers[self.order[self.cursor % len(self.order)]])
                self.cursor += 1
            cfg = dict(self.config)
            cfg['liteservers'] = chosen
            # Level 1 verifies account, shard and transaction proofs without a long initial sync.
            b = LiteBalancer.from_config(config=cfg, trust_level=1, timeout=8)
            self.balancer = b
            for peer in b._peers:
                original = peer.liteserver_request

                async def limited(name, data, _original=original):
                    await self.limiter.acquire()
                    return await _original(name, data)

                peer.liteserver_request = limited
            try:
                await asyncio.wait_for(b.start_up(), 15)
                if b.alive_peers_num:
                    return
            except Exception as e:
                log('connection failed: ' + str(e)[:200])
            await self.close()
        raise RuntimeError('no liteserver available')

    async def call(self, fn):
        last = None
        for attempt in range(4):
            try:
                if self.balancer is None or not self.balancer.alive_peers_num:
                    await self.close()
                    await self.connect()
                return await asyncio.wait_for(fn(self.balancer), 12)
            except Exception as e:
                last = e
                retry, delay = retry_policy(e, attempt)
                code = getattr(e, 'code', None)
                if code in RATE_LIMITS:
                    self.limiter.pause(delay)
                log(f'request error code={code} attempt={attempt + 1}: {type(e).__name__}: {str(e)[:180]}')
                if not retry or attempt == 3:
                    break
                # Reconnect to a different set of servers after repeated errors or proof failures.
                if attempt >= 1 or code not in RATE_LIMITS:
                    await self.close()
                await asyncio.sleep(delay)
        raise last

    async def account(self, address):
        async def run(b):
            account, shard = await b.raw_get_account_state(address)
            return account, shard
        return await self.call(run)

    async def transactions(self, req):
        from pytoniq import Address, Cell
        address = Address(req['address'])
        since = int(req['since'])
        account, shard = await self.account(address)
        if shard is None:
            raise RuntimeError('account state unavailable')
        lt, h = shard.last_trans_lt, shard.last_trans_hash
        out = []
        pages = 0
        while lt:
            pages += 1
            if pages > 400:
                raise RuntimeError('too many transactions to scan completely')
            start_lt, start_hash = lt, h

            async def page(b):
                txs, _ = await b.raw_get_transactions(address, 16, start_lt, start_hash)
                if not txs:
                    raise RuntimeError('liteserver returned no transactions')
                expected_lt, expected_hash = start_lt, start_hash
                for tx in txs:
                    if tx.lt != expected_lt or tx.cell.hash != expected_hash or tx.account_addr != address.hash_part:
                        raise RuntimeError('transaction chain verification failed')
                    expected_lt, expected_hash = tx.prev_trans_lt, tx.prev_trans_hash
                    if expected_lt >= tx.lt:
                        raise RuntimeError('transaction pagination did not advance')
                return txs

            txs = await self.call(page)
            done = False
            for tx in txs:
                if tx.now < since:
                    done = True
                    break
                out.append(boc(tx.cell))
            if done:
                break
            if txs[-1].prev_trans_lt == 0:
                break
            lt, h = txs[-1].prev_trans_lt, txs[-1].prev_trans_hash
        return {'transactions': out}

    async def confirm(self, req):
        from pytoniq import Address
        address = Address(req['address'])
        lt = int(req['lt'])
        expected = bytes.fromhex(req['hash'])

        async def run(b):
            account, shard = await b.raw_get_account_state(address)
            if shard is None or lt > shard.last_trans_lt:
                raise RuntimeError('payment is not in verified account history')
            txs, _ = await b.raw_get_transactions(address, 1, lt, expected)
            if not txs:
                raise RuntimeError('payment transaction not found')
            tx = txs[0]
            if tx.lt != lt or tx.cell.hash != expected or tx.account_addr != address.hash_part:
                raise RuntimeError('payment transaction verification failed')
            return {'transaction': boc(tx.cell)}
        return await self.call(run)

    async def handle(self, req):
        op = req.get('op')
        if op == 'transactions':
            return await self.transactions(req)
        if op == 'confirm':
            return await self.confirm(req)
        if op == 'account':
            account, _ = await self.account(req['address'])
            if account is None:
                raise RuntimeError('account state unavailable')
            return account_json(account)
        if op == 'accounts':
            return {'accounts': [account_json((await self.account(address))[0]) for address in req['addresses']]}
        if op == 'holder':
            from pytoniq import Address, begin_cell
            from pytoniq_core import StateInit
            wallet = Address(req['address'])
            collection = Address(req['collection'])
            coll, _ = await self.account(collection)
            if not coll or not getattr(coll.storage.state, 'state_init', None):
                raise RuntimeError('collection is not active')
            d = coll.storage.state.state_init.data.begin_parse()
            d.load_address()
            count = d.load_uint(64)
            d.load_ref()
            item_code = d.load_ref()
            if count > 500:
                raise RuntimeError('collection too large for direct liteserver scan')
            for i in range(count):
                data = begin_cell().store_uint(i, 64).store_address(collection).end_cell()
                item = Address((0, StateInit(code=item_code, data=data).serialize().hash))
                nft, _ = await self.account(item)
                init = getattr(nft.storage.state, 'state_init', None) if nft else None
                if not init or init.data is None:
                    raise RuntimeError('collection item is not active')
                n = init.data.begin_parse()
                index = n.load_uint(64)
                linked = n.load_address()
                if index != i or linked != collection:
                    raise RuntimeError('unexpected NFT item data')
                if n.remaining_bits and n.load_address() == wallet:
                    return {'holder': True}
            return {'holder': False}
        raise ValueError('unknown operation')


async def main():
    protocol = sys.stdout
    sys.stdout = sys.stderr
    logging.basicConfig(stream=sys.stderr, level=logging.ERROR)
    bridge = Bridge()
    try:
        while True:
            line = await asyncio.to_thread(sys.stdin.readline)
            if not line:
                break
            try:
                result = await bridge.handle(json.loads(line))
                response = {'ok': True, 'result': result}
            except Exception as e:
                response = {'ok': False, 'error': f'{type(e).__name__}: {str(e)[:300]}'}
            protocol.write(json.dumps(response) + '\n')
            protocol.flush()
    finally:
        await bridge.close()


if __name__ == '__main__':
    asyncio.run(main())
    # Avoid waiting for background threads or library tasks.
    os._exit(0)
