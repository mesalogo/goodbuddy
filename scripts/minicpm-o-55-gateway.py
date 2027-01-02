"""Linux bridge for MiniCPM-o 5.5, Python 3.12 and websockets 17."""
import asyncio
import base64
import json
import logging
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

ENGINE = 'ws://127.0.0.1:19095/backend'
PORT = int(os.getenv('MINICPM_GATEWAY_PORT', '8066'))
HOST = os.getenv('MINICPM_GATEWAY_HOST', '127.0.0.1')
LIMIT = 16 * 1024 * 1024
default = Path(os.environ['MINICPM_REFERENCE_AUDIO'])
voices = {p.stem: base64.b64encode(p.read_bytes()).decode() for p in
          [default, *sorted(default.parent.glob('*.wav'))] if p.is_file()}
model = {'id': 'MiniCPM-o-5.5', 'object': 'model', 'llm_context_limit': 4096,
         'voices': list(voices), 'capabilities': {'request_types': ['audio_duplex', 'omni_duplex', 'omni_fc'],
                                                  'modes': ['audio', 'omni']}}
busy = asyncio.Lock()


def request_handler(conn, request):
    if request.headers.get_all('Origin'):
        return conn.respond(403, 'Desktop clients only')
    path = request.path.partition('?')[0]
    if path == '/v1/realtime':
        return None
    if path not in ('/v1/info', '/v1/models'):
        return conn.respond(404, 'Not found')
    data = {'models': [model]} if path == '/v1/info' else {'object': 'list', 'data': [model]}
    response = conn.respond(200, json.dumps(data))
    del response.headers['Content-Type']
    response.headers['Content-Type'] = 'application/json'
    return response


def initialize(message, mode):
    p = message['payload']
    if message['type'] != 'session.init' or not isinstance(p, dict):
        raise ValueError()
    p['mode'] = 'full_duplex'
    p.setdefault('input_mode', mode)
    if p.get('fc_duplex'):
        if 'unit_policy' in p:
            p.setdefault('config', {}).setdefault('unit_policy', p['unit_policy'])
        segments = p.setdefault('system', {}).setdefault('segments', [])
        audio = next((s for s in segments if s.get('kind') == 'audio'), None)
        if audio is None:
            voice = p.pop('voice', '') or default.stem
            ref = {'source': 'base64', 'format': 'wav', 'data': voices[voice]}
            prompt = p.setdefault('tts_prompt_audio', ref)
            segments.extend([{'kind': 'text', 'text': '请模仿以下音色回答：'}, {'kind': 'audio', 'audio': prompt}])
        else:
            p.setdefault('tts_prompt_audio', audio['audio'])
    return json.dumps(message, ensure_ascii=False)


async def forward(client, engine):
    async for raw in client:
        message = json.loads(raw)
        kind = message['type']
        if kind == 'session.close':
            await client.send(json.dumps({'type': 'session.closed', 'reason': 'client_disconnected'}))
            return
        if kind in ('input.tool_result', 'input.tool_result.delta', 'input.tool_result.done', 'input.standalone_event'):
            message['type'] = kind[6:]
        elif kind != 'input.append':
            raise ValueError()
        await engine.send(json.dumps(message, ensure_ascii=False))


async def receive(client, engine):
    async for raw in engine:
        await client.send(raw, text=True)


async def handler(client):
    if busy.locked():
        await client.send(json.dumps({'type': 'session.closed', 'reason': 'local_model_busy'}))
        return await client.close(1013, 'local_model_busy')
    async with busy:
        try:
            async with connect(ENGINE, proxy=None, max_size=LIMIT, open_timeout=5, close_timeout=1) as engine:
                await client.send(json.dumps({'type': 'session.queue_done'}))
                mode = parse_qs(urlsplit(client.request.path).query).get('mode', ['audio'])[0]
                init = await asyncio.wait_for(client.recv(), 15)
                await engine.send(initialize(json.loads(init), mode))
                tasks = [asyncio.create_task(fn(client, engine)) for fn in (forward, receive)]
                try:
                    done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                    for task in done:
                        task.result()
                finally:
                    for task in tasks:
                        task.cancel()
                    await asyncio.gather(*tasks, return_exceptions=True)
        except (ValueError, KeyError, TypeError, AttributeError):
            await client.close(1008, 'invalid message')
        except TimeoutError:
            await client.close(1008, 'timeout')
        except (OSError, ConnectionClosed):
            await client.close(1011, 'engine offline')
        except Exception:
            logging.exception('Realtime failure')
            await client.close(1011, 'gateway failure')


async def main():
    hosts = list(dict.fromkeys(['127.0.0.1', HOST])) if HOST != '0.0.0.0' else HOST
    async with serve(handler, hosts, PORT, process_request=request_handler, max_size=LIMIT,
                     compression=None, subprotocols=['map.realtime'], close_timeout=2):
        await asyncio.Future()


if __name__ == '__main__':
    asyncio.run(main())
