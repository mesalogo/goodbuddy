import console from 'node:console'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import sherpa from 'sherpa-onnx-node'
const { readWave, OfflineSpeakerDiarization } = sherpa

const source = process.argv[2]
const segmentation = process.argv[3]
const embedding = process.argv[4]
const targetSeconds = Number(process.argv[5] ?? 7200)
if (!source || !segmentation || !embedding) throw new Error('usage: node meeting-stress-test.mjs source.wav segmentation.onnx embedding.onnx [seconds]')

const input = readWave(source)
if (input.sampleRate !== 16000) throw new Error(`expected 16kHz, got ${input.sampleRate}`)
const repeat = Math.ceil(targetSeconds * input.sampleRate / input.samples.length)
const totalSamples = Math.floor(targetSeconds * input.sampleRate)
const samples = new Float32Array(totalSamples)
for (let i = 0; i < repeat; i++) {
  const start = i * input.samples.length
  if (start >= totalSamples) break
  samples.set(input.samples.subarray(0, Math.min(input.samples.length, totalSamples - start)), start)
}

const before = process.memoryUsage()
const started = performance.now()
const diarizer = new OfflineSpeakerDiarization({
  segmentation: {
    pyannote: { model: segmentation },
    numThreads: Math.max(1, Math.min(8, Number(process.env.GB_STRESS_THREADS ?? 4))),
    provider: 'cpu'
  },
  embedding: { model: embedding, numThreads: 4, provider: 'cpu' },
  clustering: { numClusters: 20, threshold: 0.5 }
})
const loaded = performance.now()
const segments = diarizer.process(samples)
const finished = performance.now()
const after = process.memoryUsage()
const speakers = [...new Set(segments.map((s) => s.speaker))].sort((a, b) => a - b)
const bad = segments.filter((s, i) => s.start < 0 || s.end <= s.start || s.end > targetSeconds + 0.01 || (i > 0 && s.start < segments[i - 1].start))
const report = {
  targetSeconds,
  inputSeconds: input.samples.length / input.sampleRate,
  repeatCount: repeat,
  sampleRate: input.sampleRate,
  segments: segments.length,
  speakers,
  configuredMaxClusters: 20,
  invalidSegments: bad.length,
  loadMs: Math.round(loaded - started),
  processMs: Math.round(finished - loaded),
  rtf: Number(((finished - loaded) / 1000 / targetSeconds).toFixed(4)),
  rssBeforeBytes: before.rss,
  rssAfterBytes: after.rss,
  heapUsedAfterBytes: after.heapUsed
}
console.log(JSON.stringify(report, null, 2))
