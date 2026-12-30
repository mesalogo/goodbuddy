// Checks the conversation view panel and the conversation windows in the built app,
// with native input, a throwaway profile and a loopback fake model.
// Usage: npm run check:view-panel -- <layout|composer|workbar|window|stream> (default: layout)
// Needs a current build (npm run build:bundle) and a desktop session: windows open and take the focus.
// GB_CHECK_PORT (the next port is used too), GB_CHECK_CPS (characters per second of each answer)
// and GB_CHECK_LIMIT_MS are optional.
const { spawn } = require('node:child_process')
const { existsSync, mkdirSync, mkdtempSync, rmSync } = require('node:fs')
const { createServer } = require('node:http')
const { join, resolve } = require('node:path')

const root = resolve(__dirname, '..')
const mode = process.argv[2] || 'layout'
const port = Number(process.env.GB_CHECK_PORT || 11987)
if (!existsSync(join(root, 'out', 'main', 'index.js'))) throw new Error('Missing production build; run npm run build:bundle first')
const directory = join(root, 'temp', 'view-panel-check')
const artifacts = join(directory, mode)
rmSync(artifacts, { recursive: true, force: true })
mkdirSync(artifacts, { recursive: true })
const run = mkdtempSync(join(directory, 'profile-'))
mkdirSync(join(run, 'workspace'))

const paragraph = n => `## Part ${n}\n\nStreaming paragraph ${n} with **bold** and \`code\`.\n\n- item one\n- item two\n\n\`\`\`ts\nconst value${n} = ${n}\n\`\`\`\n\n`
const answer = Array.from({ length: 400 }, (_, n) => paragraph(n)).join('')
const server = createServer((request, response) => {
  if (request.method === 'GET') {
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ object: 'list', data: [{ id: 'qwen3', object: 'model' }] }))
    return
  }
  let body = ''
  request.on('data', chunk => { body += chunk })
  request.on('end', () => {
    const parsed = JSON.parse(body)
    const last = JSON.stringify(parsed.messages?.at(-1)?.content ?? '')
    const seconds = Number(/view-stream:(\d+)/.exec(last)?.[1] ?? 0)
    if (!parsed.stream) {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ id: 'x', object: 'chat.completion', model: 'qwen3', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'Title' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
      return
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: 'qwen3', choices: [{ index: 0, delta, finish_reason }] })}\n\n`)
    const end = () => { send({}, 'stop'); response.end('data: [DONE]\n\n') }
    if (!seconds) { send({ role: 'assistant', content: 'Title' }); end(); return }
    const started = Date.now()
    let offset = 0
    const tick = () => {
      if (response.destroyed) return
      const elapsed = Date.now() - started
      const due = Math.min(answer.length, Math.ceil(elapsed * Number(process.env.GB_CHECK_CPS || 400) / 1000)) // characters per second
      while (offset < due) { send({ content: answer.slice(offset, offset + 12) }); offset += 12 }
      if (elapsed >= seconds * 1000) end()
      else setTimeout(tick, 15)
    }
    tick()
  })
})

server.once('error', error => { rmSync(run, { recursive: true, force: true }); throw new Error(`Cannot listen on 127.0.0.1:${port}; set GB_CHECK_PORT to a free port`, { cause: error }) })
server.listen(port, '127.0.0.1', () => {
  const env = {
    ...process.env, GB_CHECK_RUN: run, GB_CHECK_ARTIFACTS: artifacts, GB_CHECK_ROOT: root, GB_CHECK_MODE: mode,
    TEMP: run, TMP: run, GOODBUDDY_WORKSPACE: join(run, 'workspace'),
    GOODBUDDY_MODEL_API_KEY: 'loopback', GOODBUDDY_MODEL_BASE_URL: `http://127.0.0.1:${port}/v1`, GOODBUDDY_MODEL_NAME: 'qwen3'
  }
  for (const key of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'GOODBUDDY_BIGTOKEN_API_KEY', 'GOODBUDDY_BIGTOKEN_BASE_URL', 'GOODBUDDY_BIGTOKEN_MODEL']) delete env[key]
  // The app reads a port it chose itself from the default profile, which this run does not use.
  const child = spawn(require('electron'), [`--remote-debugging-port=${port + 1}`, join(root, 'tests', 'support', 'view-panel-driver.mjs')], { cwd: root, env, stdio: 'inherit' })
  const timer = setTimeout(() => {
    console.log('FAIL time limit reached')
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill('SIGKILL')
  }, Number(process.env.GB_CHECK_LIMIT_MS || 240_000))
  child.once('exit', code => {
    clearTimeout(timer)
    server.closeAllConnections()
    server.close()
    try { rmSync(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { console.log('profile kept', run) }
    console.log(`exit ${code}; screenshots and result.json: ${artifacts}`)
    process.exitCode = code ?? 1
  })
})
