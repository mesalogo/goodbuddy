import console from 'node:console'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import sherpa from 'sherpa-onnx'
const { readWave, createOfflineRecognizer } = sherpa

const source = process.argv[2]
const model = process.argv[3]
const tokens = process.argv[4]
const targetSeconds = Number(process.argv[5] ?? 7200)
if (!source || !model || !tokens) throw new Error('usage: node meeting-asr-stress-test.mjs source.wav model.onnx tokens.txt [seconds]')
const input = readWave(source)
if (input.sampleRate !== 16000) throw new Error(`expected 16kHz, got ${input.sampleRate}`)
const totalSamples = Math.floor(targetSeconds * input.sampleRate)
const chunkSamples = 20 * input.sampleRate
const started = performance.now()
let chunks = 0
let failed = 0
let chars = 0
for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
  const samples = new Float32Array(Math.min(chunkSamples, totalSamples - offset))
  for (let i = 0; i < samples.length; i++) samples[i] = input.samples[(offset + i) % input.samples.length]
  try {
    const recognizer = createOfflineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        tokens,
        numThreads: 2,
        debug: 0,
        provider: 'cpu',
        senseVoice: { model, language: 'auto', useInverseTextNormalization: 1 }
      }
    })
    const stream = recognizer.createStream()
    stream.acceptWaveform(16000, samples)
    recognizer.decode(stream)
    const result = recognizer.getResult(stream)
    chars += typeof result?.text === 'string' ? result.text.length : 0
    stream.free()
    recognizer.free()
  } catch {
    failed++
  }
  chunks++
  if (chunks % 30 === 0) console.error(`processed ${chunks} chunks`)
}
const elapsed = (performance.now() - started) / 1000
console.log(JSON.stringify({
  targetSeconds,
  chunkSeconds: 20,
  chunks,
  failed,
  outputCharacters: chars,
  elapsedSeconds: Number(elapsed.toFixed(2)),
  rtf: Number((elapsed / targetSeconds).toFixed(4))
}, null, 2))
