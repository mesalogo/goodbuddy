"""GoodBuddy 实时语音网关：用一份 MiniCPM-o 4.5 权重负责“听”和“说”。

网关只做语音检测、转写和朗读，不生成回答；回答由 GoodBuddy 的 Agent Runtime 产生。
协议见 docs/features/full-duplex-voice/technical-design.md。

以隔离模式启动，依赖目录通过 --site 传入，避免当前目录或模型目录中的同名文件被导入：

  python -I minicpm-voice-gateway.py --model <权重目录> --vad <silero_vad.onnx> --voices <音色目录> --site <依赖目录> ...
"""
import argparse
import asyncio
import glob
import http
import itertools
import json
import os
import queue
import re
import struct
import sys
import threading
import time

parser = argparse.ArgumentParser()
parser.add_argument('--model', required=True, help='MiniCPM-o 4.5 权重目录')
parser.add_argument('--vad', required=True, help='silero_vad.onnx 路径')
parser.add_argument('--voices', help='音色目录：每个 WAV 是一段 5 到 15 秒的参考音，文件名就是音色名')
parser.add_argument('--site', action='append', default=[], help='额外依赖目录，可重复')
parser.add_argument('--host', default='0.0.0.0')
parser.add_argument('--port', type=int, default=8765)
args = parser.parse_args()

# Extra packages win over the venv but never over the standard library.
position = next((i for i, p in enumerate(sys.path) if p.endswith('site-packages')), len(sys.path))
sys.path[position:position] = args.site

import av  # noqa: E402
import numpy as np  # noqa: E402
import onnxruntime  # noqa: E402
import s3tokenizer  # noqa: E402
import s3tokenizer.utils  # noqa: E402
import soundfile as sf  # noqa: E402
import stepaudio2.token2wav as token2wav_mod  # noqa: E402
import torch  # noqa: E402
import torchaudio  # noqa: E402
import websockets  # noqa: E402
from transformers import AutoModel  # noqa: E402

INPUT_RATE, OUTPUT_RATE = 16000, 24000
OPUS_FRAME = OUTPUT_RATE // 50  # 20 ms
# The first voice is the default one.
VOICES = {'默认女声': os.path.join(args.model, 'assets', 'HT_ref_audio.wav')}
for file in sorted(glob.glob(os.path.join(args.voices, '*.wav'))) if args.voices else []:
    VOICES[os.path.splitext(os.path.basename(file))[0]] = file
ASR_PROMPT = '请仔细听这段音频片段，并将其内容逐字记录。'

FRAME = 512  # 32 ms, the only frame size Silero accepts at 16 kHz
SPEECH_ON, SPEECH_OFF = 0.5, 0.35
START_WINDOW, START_FRAMES = 10, 7  # speech starts once 7 of the last 10 frames are voiced
PRE_ROLL_FRAMES = 16
END_FRAMES = 31  # about 1 s of silence ends the turn unless the client asks for another pause
END_SILENCE_MS = (200, 5000)  # the pauses a client may ask for
PAUSE_FRAMES = 7  # about 0.2 s of silence ends a piece that is transcribed early
MIN_VOICED_FRAMES = 3  # fewer than this since the last pause is noise
KEEP_FRAMES = 2 * INPUT_RATE // FRAME  # shorter pieces are transcribed again together with the next one
MAX_SEGMENT_FRAMES = 28 * INPUT_RATE // FRAME  # the audio encoder works on windows up to 30 s


def load_audio(path, sr=INPUT_RATE):
    audio, rate = sf.read(path, dtype='float32')
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    return torchaudio.functional.resample(torch.from_numpy(audio), rate, sr)


def torchaudio_load(path, backend=None):
    audio, rate = sf.read(path, dtype='float32', always_2d=True)
    return torch.from_numpy(audio.T.copy()), rate


# The packaged loaders need torchcodec, which has no build for this platform.
s3tokenizer.load_audio = load_audio
s3tokenizer.utils.load_audio = load_audio
token2wav_mod.torchaudio.load = torchaudio_load


class Speech:
    """Model access. Every method runs on the single worker thread."""

    def __init__(self):
        self.model = AutoModel.from_pretrained(
            args.model, trust_remote_code=True, attn_implementation='sdpa', torch_dtype=torch.bfloat16,
            init_vision=False, init_audio=True, init_tts=True)
        self.model.eval().cuda()
        self.model.init_tts()
        self.model.reset_session(reset_token2wav_cache=True)
        # Prepared once, so that changing the voice costs nothing while speaking.
        self.voices = {name: self.prepare_voice(load_audio(file).numpy()) for name, file in VOICES.items()}
        self.sessions = itertools.count(1)
        for _ in self.speak('你好，我准备好了。', next(iter(VOICES))):
            pass
        self.transcribe(np.zeros(INPUT_RATE * 3, np.float32))

    def prepare_voice(self, ref):
        self.model.init_token2wav_cache(prompt_speech_16k=ref)
        system = {'role': 'system', 'content': [
            '模仿音频样本的音色并生成新的内容。', ref,
            '请用这种声音风格来为用户提供帮助。 直接作答，不要有冗余内容']}
        return system, self.model.token2wav_cache, self.model.tts.audio_tokenizer.cache

    def transcribe(self, audio):
        return self.model.chat(
            msgs=[{'role': 'user', 'content': [ASR_PROMPT, audio]}], do_sample=False, max_new_tokens=256,
            use_tts_template=True, generate_audio=False)

    def speak(self, text, voice):
        if voice not in self.voices:
            raise ValueError(f'没有音色“{voice}”')
        system, self.model.token2wav_cache, self.model.tts.audio_tokenizer.cache = self.voices[voice]
        session = f's{next(self.sessions)}'
        user = {'role': 'user', 'content': ['请朗读以下内容。 ' + text]}
        self.model.streaming_prefill(session_id=session, msgs=[system], omni_mode=False, is_last_chunk=True)
        self.model.streaming_prefill(session_id=session, msgs=[user], omni_mode=False, is_last_chunk=True)
        stream = self.model.streaming_generate(
            session_id=session, generate_audio=True, use_tts_template=True, enable_thinking=False,
            teacher_forcing=True, teacher_forcing_text=text)
        try:
            for wav, _ in stream:
                samples = wav.detach().float().cpu().numpy().reshape(-1)
                yield (np.clip(samples, -1, 1) * 32767).astype('<i2')
        finally:
            stream.close()


class Piece:
    """A part of a turn, and its text once transcribed."""

    def __init__(self, frames, probabilities):
        self.frames, self.probabilities, self.text = frames, probabilities, None


class TurnDetector:
    """Splits the microphone stream into user turns with Silero VAD."""

    def __init__(self, session):
        self.session = session
        self.early = False  # also cut turns into pieces at pauses
        self.end_frames = END_FRAMES
        self.pieces = []
        self.state = np.zeros((2, 1, 128), np.float32)
        self.context = np.zeros(64, np.float32)
        self.pending = np.zeros(0, np.float32)
        self.frames, self.probabilities = [], []
        self.speaking, self.silent = False, 0

    def probability(self, frame):
        window = np.concatenate([self.context, frame])[None]
        output, self.state = self.session.run(
            None, {'input': window, 'state': self.state, 'sr': np.array(INPUT_RATE, np.int64)})
        self.context = frame[-64:]
        return float(output.reshape(-1)[0])

    def feed(self, samples):
        """Yields ('start', None), ('pause', piece) and ('end', pieces)."""
        self.pending = np.concatenate([self.pending, samples])
        while len(self.pending) >= FRAME:
            frame, self.pending = self.pending[:FRAME], self.pending[FRAME:]
            probability = self.probability(frame)
            self.frames.append(frame)
            self.probabilities.append(probability)
            if not self.speaking:
                self.frames = self.frames[-PRE_ROLL_FRAMES:]
                self.probabilities = self.probabilities[-PRE_ROLL_FRAMES:]
                if sum(p >= SPEECH_ON for p in self.probabilities[-START_WINDOW:]) >= START_FRAMES:
                    self.speaking, self.silent = True, 0
                    yield 'start', None
                continue
            self.silent = self.silent + 1 if probability < SPEECH_OFF else 0
            if self.early and self.silent == PAUSE_FRAMES and sum(
                    p >= SPEECH_ON for p in self.probabilities) >= MIN_VOICED_FRAMES:
                yield 'pause', self.cut()
            if self.silent >= self.end_frames:
                # What follows the last pause of a turn is silence or noise.
                if not self.pieces:
                    self.cut()
                pieces, self.pieces = self.pieces, []
                self.frames, self.probabilities, self.speaking = [], [], False
                yield 'end', pieces

    def cut(self):
        if self.pieces and len(self.pieces[-1].frames) < KEEP_FRAMES:
            short = self.pieces.pop()
            self.frames, self.probabilities = short.frames + self.frames, short.probabilities + self.probabilities
        self.pieces.append(Piece(self.frames, self.probabilities))
        self.frames, self.probabilities = [], []
        return self.pieces[-1]


def silence_frames(ms):
    """The frames of silence that end a turn, for a pause the client asked for."""
    low, high = END_SILENCE_MS
    return max(1, round(min(max(float(ms), low), high) * INPUT_RATE / FRAME / 1000))


def split_turn(frames, probabilities):
    """Cuts turns longer than the encoder window at their quietest point."""
    while len(frames) > MAX_SEGMENT_FRAMES:
        half = MAX_SEGMENT_FRAMES // 2
        cut = half + int(np.argmin(probabilities[half:MAX_SEGMENT_FRAMES])) + 1
        yield np.concatenate(frames[:cut])
        frames, probabilities = frames[cut:], probabilities[cut:]
    if frames:
        yield np.concatenate(frames)


class OpusEncoder:
    """Raw PCM needs 384 kbit/s, which stalls VPN links and delays interruptions."""

    def __init__(self):
        self.codec = av.CodecContext.create('libopus', 'w')
        self.codec.sample_rate, self.codec.layout, self.codec.format = OUTPUT_RATE, 'mono', 's16'
        self.codec.bit_rate = 32000
        self.pending = np.zeros(0, np.int16)
        self.position = 0

    def encode(self, samples, last=False):
        """Returns complete packets, each with a 16-bit length in front."""
        self.pending = np.concatenate([self.pending, samples])
        if last:
            self.pending = np.pad(self.pending, (0, -len(self.pending) % OPUS_FRAME))
        packets = []
        while len(self.pending) >= OPUS_FRAME:
            frame = av.AudioFrame.from_ndarray(self.pending[None, :OPUS_FRAME], format='s16', layout='mono')
            self.pending = self.pending[OPUS_FRAME:]
            frame.sample_rate, frame.pts = OUTPUT_RATE, self.position
            self.position += OPUS_FRAME
            packets += [bytes(packet) for packet in self.codec.encode(frame)]
        return b''.join(struct.pack('<H', len(packet)) + packet for packet in packets)


class Connection:
    def __init__(self, loop):
        self.encoder = OpusEncoder()  # used by the worker thread only
        self.loop = loop
        self.outgoing = asyncio.Queue()
        self.closed = False
        self.speech_epoch = 0  # raised by cancel; older speak jobs stop

    def send(self, message):
        """Callable from any thread."""
        data = message if isinstance(message, bytes) else json.dumps(message, ensure_ascii=False)
        self.loop.call_soon_threadsafe(self.outgoing.put_nowait, data)


TRANSCRIBE, SPEAK = 0, 1  # a finished user turn goes ahead of queued speech
jobs = queue.PriorityQueue()
job_order = itertools.count()


def submit(priority, run):
    jobs.put((priority, next(job_order), run))


def transcribe_piece(speech, piece):
    if piece.text is None:
        text = ''.join(speech.transcribe(part).strip() for part in split_turn(piece.frames, piece.probabilities))
        piece.text = text if re.search(r'\w', text) else ''
    return piece.text


def join_texts(texts):
    joined = ''
    for text in texts:
        # English needs a space between two pieces, Chinese does not.
        joined += ' ' + text if joined and text and joined[-1].isascii() and text[0].isascii() else text
    return joined


def early_job(speech, connection, piece):
    if connection.closed:
        return
    try:
        transcribe_piece(speech, piece)
    except Exception as error:  # noqa: BLE001 - tried again when the turn ends
        print(f'early transcribe failed: {error!r}', flush=True)


def transcribe_job(speech, connection, turn_id, pieces):
    if connection.closed:
        return
    started = time.perf_counter()
    try:
        text = join_texts([transcribe_piece(speech, piece) for piece in pieces])
    except Exception as error:  # noqa: BLE001 - reported to the client
        print(f'transcribe failed: {error!r}', flush=True)
        connection.send({'type': 'error', 'turn': turn_id, 'message': f'转写失败：{error}'})
        return
    connection.send({'type': 'transcript', 'turn': turn_id, 'text': text,
                     'audioMs': sum(len(piece.frames) for piece in pieces) * FRAME * 1000 // INPUT_RATE,
                     'computeMs': round((time.perf_counter() - started) * 1000)})


def speak_job(speech, connection, epoch, speech_id, text, voice, raw):
    def cancelled():
        return connection.closed or connection.speech_epoch != epoch

    def send_audio(samples, last=False):
        data = samples.tobytes() if raw else connection.encoder.encode(samples, last)
        if data:
            connection.send(struct.pack('<I', speech_id) + data)

    try:
        if not cancelled():
            stream = speech.speak(text, voice)
            try:
                for samples in stream:
                    if cancelled():
                        break
                    send_audio(samples)
            finally:
                stream.close()
            send_audio(np.zeros(0, np.int16), last=True)
    except Exception as error:  # noqa: BLE001 - reported to the client
        print(f'speak failed: {error!r}', flush=True)
        connection.send({'type': 'error', 'id': speech_id, 'message': f'朗读失败：{error}'})
        return
    connection.send({'type': 'speak-done', 'id': speech_id, 'cancelled': cancelled()})


def worker(ready):
    started = time.time()
    speech = Speech()
    print(f'model ready in {time.time() - started:.1f}s', flush=True)
    torch.cuda.empty_cache()
    ready.set()
    while True:
        _, _, run = jobs.get()
        run(speech)
        # Every voice and text length leaves blocks of other sizes behind: 5 GB after 24 sentences in 6 voices.
        torch.cuda.empty_cache()


active = None


async def handle(ws):
    global active
    if active is not None:
        await ws.send(json.dumps({'type': 'error', 'message': '语音服务正在被另一个会话使用'}, ensure_ascii=False))
        return
    connection = active = Connection(asyncio.get_running_loop())
    detector = TurnDetector(vad)
    turn_id = 0

    async def send_loop():
        while True:
            await ws.send(await connection.outgoing.get())

    sender = asyncio.create_task(send_loop())
    connection.send({'type': 'ready', 'model': 'MiniCPM-o 4.5', 'inputRate': INPUT_RATE, 'outputRate': OUTPUT_RATE,
                     'voices': list(VOICES)})
    try:
        async for message in ws:
            if isinstance(message, bytes):
                samples = np.frombuffer(message, dtype='<i2').astype(np.float32) / 32768.0
                for kind, value in detector.feed(samples):
                    if kind == 'start':
                        turn_id += 1
                        connection.send({'type': 'speech-start', 'turn': turn_id})
                    elif kind == 'pause':
                        submit(TRANSCRIBE, lambda speech, piece=value: early_job(speech, connection, piece))
                    else:
                        connection.send({'type': 'speech-end', 'turn': turn_id})
                        submit(TRANSCRIBE, lambda speech, t=turn_id, pieces=value: transcribe_job(
                            speech, connection, t, pieces))
                continue
            command = json.loads(message)
            if command['type'] == 'speak':
                submit(SPEAK, lambda speech, e=connection.speech_epoch, i=int(command['id']), t=str(command['text']),
                       v=command.get('voice') or next(iter(VOICES)),
                       raw=command.get('format') == 'pcm': speak_job(speech, connection, e, i, t, v, raw))
            elif command['type'] == 'cancel':
                connection.speech_epoch += 1
            elif command['type'] == 'transcribe-early':
                detector.early = True
            elif command['type'] == 'turn-end-silence':
                detector.end_frames = silence_frames(command['ms'])
    except websockets.ConnectionClosed:
        pass
    finally:
        connection.closed = True
        active = None
        sender.cancel()


def list_voices(connection, request):
    """GET <address>/voices needs no session, so it also works while one is running."""
    if request.path.endswith('/voices'):
        return connection.respond(http.HTTPStatus.OK, json.dumps(list(VOICES), ensure_ascii=False))


async def main():
    ready = threading.Event()
    threading.Thread(target=worker, args=(ready,), daemon=True).start()
    await asyncio.to_thread(ready.wait)
    async with websockets.serve(handle, args.host, args.port, max_size=1_000_000, compression=None,
                                ping_interval=10, ping_timeout=20, process_request=list_voices):
        print(f'listening on ws://{args.host}:{args.port}', flush=True)
        await asyncio.Future()


def exit_on_worker_failure(details):
    # A dead worker would leave a gateway that accepts sessions and never answers.
    sys.excepthook(details.exc_type, details.exc_value, details.exc_traceback)
    os._exit(1)


threading.excepthook = exit_on_worker_failure
options = onnxruntime.SessionOptions()
options.intra_op_num_threads = options.inter_op_num_threads = 1
vad = onnxruntime.InferenceSession(args.vad, options, providers=['CPUExecutionProvider'])
asyncio.run(main())
