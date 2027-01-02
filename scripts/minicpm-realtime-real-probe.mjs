import WebSocket from 'ws'

const url = process.argv[2] ?? 'ws://10.7.0.152:8066/v1/realtime'
const resultField = process.argv[3] ?? 'content'
const systemArg = process.argv[4]
const system = systemArg
  ? JSON.parse(systemArg.startsWith('b64:')
    ? Buffer.from(systemArg.slice(4), 'base64').toString('utf8')
    : systemArg)
  : undefined
const timeoutMs = 30_000
const samples = 16_000
const pcm = new Float32Array(samples)
for (let i = 0; i < samples; i += 1) {
  // A bounded synthetic voice-like input exercises the real FC Unit path
  // without requiring a microphone or writing user audio to disk.
  pcm[i] = 0.08 * Math.sin(2 * Math.PI * 220 * i / 16_000)
}
const audio = Buffer.from(pcm.buffer).toString('base64')
const events = []

const result = await new Promise((resolve, reject) => {
  const socket = new WebSocket(url, ['map.realtime'])
  let sent = false
  let toolResultSent = false
  let toolCallId
  const timer = setTimeout(() => {
    socket.close()
    resolve({ url, eventTypes: [...new Set(events.map((event) => event.type))], events, timedOut: true })
  }, timeoutMs)
  const finish = (value) => {
    clearTimeout(timer)
    socket.close()
    resolve(value)
  }
  socket.on('open', () => {
    const payload = {
      type: 'session.init',
      payload: { voice: '', fc_duplex: true, generate_audio: true, input_mode: 'audio', ...(system ? { system } : {}) }
    }
    socket.send(JSON.stringify(payload))
  })
  socket.on('message', (raw, isBinary) => {
    if (isBinary) {
      events.push({ type: 'binary', bytes: raw.length })
      return
    }
    let event
    try { event = JSON.parse(raw.toString()) } catch { events.push({ type: 'invalid-json', text: raw.toString().slice(0, 200) }); return }
    events.push(event)
    if (event.type === 'response.tool_call.begin') toolCallId = event.tool_call_id
    if (event.type === 'response.non_spoken.end' && toolCallId && !toolResultSent) {
      toolResultSent = true
      const body = { type: 'input.tool_result', tool_call_id: toolCallId }
      body[resultField] = resultField === 'content' ? { status: 'real-service-probe', message: 'Tool execution intentionally skipped by probe.' } : 'Tool execution intentionally skipped by probe.'
      socket.send(JSON.stringify(body))
    }
    if ((event.type === 'session.created' || event.type === 'session.ready') && !sent) {
      sent = true
      socket.send(JSON.stringify({ type: 'input.append', input: { input_id: 'probe_000001', audio_base64: audio } }))
    }
    if (event.type === 'session.closed') finish({ url, eventTypes: [...new Set(events.map((item) => item.type))], events, timedOut: false })
  })
  socket.on('error', (error) => { clearTimeout(timer); reject(error) })
})

console.log(JSON.stringify(result, null, 2))
