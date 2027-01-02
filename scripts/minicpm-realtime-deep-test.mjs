import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import console from 'node:console'
import { clearTimeout, setTimeout } from 'node:timers'
import { setTimeout as sleep } from 'node:timers/promises'

const url = process.argv[2] ?? 'ws://10.7.0.152:8066/v1/realtime'
const timeoutMs = 45_000
const audio = Buffer.from(Float32Array.from({ length: 16_000 }, (_, i) => 0.08 * Math.sin(2 * Math.PI * 220 * i / 16_000)).buffer).toString('base64')

const tool = {
  type: 'function',
  function: {
    name: 'report_probe',
    description: 'Report the probe status.',
    parameters: {
      type: 'object',
      properties: { status: { type: 'string' } },
      required: ['status']
    }
  }
}

async function probe(check) {
  const socket = new WebSocket(url, ['map.realtime'], { handshakeTimeout: 5000 })
  const timer = setTimeout(() => socket.terminate(), timeoutMs)
  const closed = once(socket, 'close').catch(error => [0, error])
  // Subscribe before open: queue_done may share the handshake's network packet.
  const events = on(socket, 'message', { close: ['close'] })
  const next = async () => {
    const event = await events.next()
    if (event.done) assert.fail(`unexpected close: ${await closed}`)
    return JSON.parse(event.value[0].toString())
  }
  try {
    return await check(next, message => socket.send(JSON.stringify(message)), closed)
  } finally {
    socket.close()
    await closed
    clearTimeout(timer)
    await events.return()
  }
}

async function runCase(name, payload) {
  return probe(async (next, send) => {
    assert.equal((await next()).type, 'session.queue_done')
    send({ type: 'session.init', payload })
    assert.equal((await next()).type, 'session.created')
    send({ type: 'input.append', input: { input_id: `${name}_audio`, audio_base64: audio } })
    const eventTypes = []
    const expected = payload.fc_duplex ? 'response.unit.committed' : 'response.output.delta'
    while (!eventTypes.includes(expected)) {
      const { type } = await next()
      assert(!['error', 'session.closed'].includes(type), type)
      eventTypes.push(type)
    }
    return { name, eventTypes }
  })
}

const results = []
try {
  const info = await globalThis.fetch(url.replace(/^ws/, 'http').replace(/\/v1\/realtime$/, '/v1/info'), { signal: globalThis.AbortSignal.timeout(10000) }).then(response => response.json())
  results.push({ name: 'http-info', ok: info.models?.[0]?.id === 'MiniCPM-o-5.5', model: info.models?.[0] })
} catch (error) {
  results.push({ name: 'http-info', ok: false, error: String(error) })
}

assert(results[0].ok)
await probe(async (next, send, closed) => {
  assert.equal((await next()).type, 'session.queue_done')
  await probe(async (read, _, busy) => {
    assert.equal((await read()).reason, 'local_model_busy')
    assert.equal((await busy)[0], 1013)
    results.push({ name: 'busy', code: 1013 })
  })
  send({ type: 'not.session.init', payload: {} })
  assert.equal((await closed)[0], 1008)
  results.push({ name: 'invalid-init', code: 1008 })
})
await sleep(1000)
results.push(await runCase('audio', {
  input_mode: 'audio', fc_duplex: false, generate_audio: true,
  system: { segments: [{ kind: 'text', text: '你是一个简短、可靠的测试助手。' }] }
}))

await sleep(1000)
results.push(await runCase('fc', {
  input_mode: 'audio', fc_duplex: true, generate_audio: true,
  system: { segments: [{ kind: 'text', text: '你是一个简短、可靠的工具调用测试助手。' }], tools: [tool] }
}))

console.log(JSON.stringify({ url, results }, null, 2))
