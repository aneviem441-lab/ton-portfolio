import asyncio
import importlib.util
import json
import sys
import time
import types
import unittest
from pathlib import Path
from unittest.mock import patch, AsyncMock

spec = importlib.util.spec_from_file_location('liteserver', Path(__file__).resolve().parents[1] / 'scripts' / 'liteserver.py')
ls = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ls)


class ServerError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(str(code))


class LiteserverTests(unittest.IsolatedAsyncioTestCase):
    async def run_errors(self, errors):
        b = ls.Bridge()
        b.balancer = types.SimpleNamespace(alive_peers_num=3)
        connections = []

        async def connect():
            connections.append(1)
            b.balancer = types.SimpleNamespace(alive_peers_num=3)

        b.connect = connect
        b.close = AsyncMock(side_effect=lambda: setattr(b, 'balancer', None))
        calls = []

        async def fn(_):
            calls.append(1)
            if errors:
                raise errors.pop(0)
            return 'ok'

        sleep = AsyncMock()
        with patch.object(ls.asyncio, 'sleep', sleep), patch.object(ls, 'log'):
            try:
                result = await b.call(fn)
            except Exception as e:
                result = e
        return result, len(calls), [c.args[0] for c in sleep.call_args_list], connections, b

    async def test_rate_limit_backs_off_exponentially(self):
        result, calls, delays, _, b = await self.run_errors([ServerError(228), ServerError(228)])
        self.assertEqual(result, 'ok')
        self.assertEqual(calls, 3)
        self.assertEqual(delays, [1.0, 2.0])
        self.assertGreater(b.limiter.paused_until, time.monotonic())

    async def test_internal_and_standard_errors_retry_on_other_servers(self):
        for code in [5556, 5555, 651, 652, -400, 400, 403, 500]:
            with self.subTest(code=code):
                result, calls, _, _, _ = await self.run_errors([ServerError(code)])
                self.assertEqual((result, calls), ('ok', 2))
        for error in [ServerError(5555), ConnectionError('lost'), RuntimeError('Proof check failed')]:
            result, calls, _, connections, _ = await self.run_errors([error])
            self.assertEqual((result, calls), ('ok', 2))
            self.assertEqual(len(connections), 1)

    async def test_retries_are_bounded(self):
        result, calls, _, _, _ = await self.run_errors([ServerError(5555) for _ in range(10)])
        self.assertIsInstance(result, ServerError)
        self.assertEqual(calls, 4)

    async def test_rate_limiter(self):
        limiter = ls.RateLimiter(limit=2, window=0.15)
        start = time.monotonic()
        await asyncio.gather(*(limiter.acquire() for _ in range(3)))
        self.assertGreaterEqual(time.monotonic() - start, 0.14)

    def test_config_uses_saved_public_config_on_download_failure(self):
        with patch.object(ls.urllib.request, 'urlopen', side_effect=OSError('offline')), patch.object(ls, 'log'):
            cfg = ls.load_config()
        self.assertGreaterEqual(len(cfg['liteservers']), 2)
        with self.assertRaises(ValueError):
            ls.validate_config({'liteservers': []})


if __name__ == '__main__':
    unittest.main()
