import { app, BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { registerIpcHandlers } from '../../src/main/ipc'
import { registerDeviceSharingIpc } from '../../src/main/device-sharing-ipc'
import { DeviceSharingService } from '../../src/main/device-sharing-service'
import { AssistantDatabase } from '../../src/main/assistant/assistant-database'
import { ApplicationSettingsStore } from '../../src/main/application-settings-store'
import { RuntimeSettingsStore } from '../../src/main/runtime-settings-store'
import { createModelProfileRuntime } from '../../src/main/agent/create-runtime'
import { ContextManager } from '../../src/main/context-manager'
import { defaultRuntimeSettings } from '../../src/shared/contracts'
import { prepareAccountRegistration, publishAdminPersona, publishSharingModels } from './sharing-model-fixture'

const directory = process.env.GB_PERSONA_DIRECTORY!
const realServerUrl = process.env.GB_SHARING_URL
const personaName = 'Contract Helper'
const stubPersonaId = 'persona-stub-1'
const stubAnswer = 'The support code is ORCHID-58.'
const realCodeWord = 'ORCHID-58'
app.setPath('userData', join(directory, 'profile'))
// A window covered by other windows is treated as hidden and drops synthetic input.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const listen = async (server: Server): Promise<number> => {
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  assert(address && typeof address !== 'string')
  return address.port
}
const close = (server: Server): Promise<void> => {
  server.closeAllConnections()
  return new Promise(resolve => server.close(() => resolve()))
}

/** Implements the device-sharing endpoints the persona path uses and checks the device credential and bodies. */
async function startPersonaStub() {
  const state = { credential: '', deviceId: '', personaReads: 0, questions: [] as string[], held: false, aborted: false, unexpected: [] as string[], holdNext: false }
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    const path = new URL(request.url ?? '/', 'http://stub').pathname
    const json = (status: number, value: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(value))
    }
    const authorization = request.headers.authorization ?? ''
    const deviceId = String(request.headers['x-device-id'] ?? '')
    if (request.method === 'POST' && path === '/api/v1/device-sharing/devices/register') {
      const input = JSON.parse(body) as { id: string; name: string; platform: string; appVersion: string }
      if (state.credential || !/^Bearer [a-f0-9]{64}$/u.test(authorization) || deviceId !== input.id) {
        state.unexpected.push(`register ${deviceId}`)
        json(400, { message: 'bad registration' }); return
      }
      state.credential = authorization; state.deviceId = deviceId
      const now = new Date().toISOString()
      json(200, { ...input, registrationStatus: 'approved', authenticationMode: 'anonymous', registeredAt: now, updatedAt: now }); return
    }
    if (!state.credential || authorization !== state.credential || deviceId !== state.deviceId) {
      state.unexpected.push(`credential ${request.method} ${path}`)
      json(401, { code: 'DEVICE_CREDENTIAL_INVALID', message: 'Unknown device credential' }); return
    }
    if (request.method === 'GET' && path === '/api/v1/device-sharing/personas') {
      state.personaReads++
      const persona = (id: string, name: string, status: string) => ({ id, revision: 1, ownerId: 'admin', origin: 'admin', execution: 'server', name,
        description: 'Answers contract and support questions', modelId: 'model-1', skillVersionIds: [], knowledgeBaseIds: [], sourceIds: ['source-1'], status, createdAt: '2026-12-09T00:00:00.000Z', updatedAt: '2026-12-09T00:00:00.000Z' })
      json(200, { personas: [persona(stubPersonaId, personaName, 'published'), persona('persona-paused', 'Contract Archive', 'paused')],
        canCreate: false, models: [], skills: [], knowledgeBases: [], sources: [], subjects: { members: [], groups: [] } }); return
    }
    if (request.method === 'POST' && path === `/api/v1/device-sharing/personas/${stubPersonaId}/chat`) {
      const input = JSON.parse(body) as Record<string, unknown>
      if (request.headers['content-type'] !== 'application/json' || Object.keys(input).join() !== 'message' || typeof input.message !== 'string') {
        state.unexpected.push(`chat body ${body}`)
        json(400, { message: 'bad chat body' }); return
      }
      state.questions.push(input.message)
      if (state.holdNext) {
        state.holdNext = false; state.held = true
        response.once('close', () => { if (!response.writableEnded) state.aborted = true })
        return
      }
      json(200, { answer: stubAnswer, model: 'stub-model', aiGenerated: true,
        sources: [{ id: 'source-1', name: 'Support handbook', versionId: 'v1', filename: 'handbook.md' }], skills: [], citations: [], knowledge: [] }); return
    }
    state.unexpected.push(`${request.method} ${path}`)
    json(404, { message: 'not found' })
  })
  return { state, server, url: `http://127.0.0.1:${await listen(server)}` }
}

void app.whenReady().then(async () => {
  // A configured Runtime that must never be called by a persona message.
  const modelPayloads: string[] = []
  const modelServer = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += chunk
    modelPayloads.push(body)
    response.setHeader('Content-Type', 'text/event-stream')
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'RUNTIME REPLY' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  const modelPort = await listen(modelServer)
  const stub = realServerUrl ? undefined : await startPersonaStub()
  const sharing = new DeviceSharingService(join(directory, 'sharing-settings.json'), 'persona-mention-e2e')
  await sharing.saveSettings({ name: 'Persona mention device', serverUrl: realServerUrl ?? stub!.url })
  let persona: { id: string; name: string }
  if (realServerUrl) {
    // Model publication targets an already registered device; the account registration then links it to the member.
    await sharing.registerDevice()
    await publishSharingModels(directory, realServerUrl, (await sharing.getSettings()).deviceId)
    const account = await prepareAccountRegistration(realServerUrl)
    await sharing.registerDevice({ mode: 'account', username: account.username, password: account.password })
    persona = await publishAdminPersona(realServerUrl, account.memberId, personaName,
      'You are a clearly labeled AI test persona. Follow the user formatting request exactly and keep the reply under 20 words.')
  } else {
    await sharing.registerDevice()
    persona = { id: stubPersonaId, name: personaName }
  }

  const settingsStore = new RuntimeSettingsStore(join(directory, 'runtime.json'), {
    isAvailable: () => false, encrypt: () => { throw new Error('No credentials') }, decrypt: () => { throw new Error('No credentials') }
  }, {})
  const profileId = randomUUID()
  await settingsStore.update({ ...defaultRuntimeSettings, apiKey: { action: 'keep' }, provider: 'model', workspacePath: directory,
    deepseekHarnessModelSource: { kind: 'platform' },
    modelProfiles: [{ id: profileId, name: 'Local fixture', baseUrl: `http://127.0.0.1:${modelPort}/v1`,
      modelName: 'fixture', protocol: 'openai-chat-completions', authentication: 'none', imageGenerationQuality: 'auto', apiKey: { action: 'keep' } }],
    defaultModelProfileId: profileId, contextCompression: { ...defaultRuntimeSettings.contextCompression, enabled: false }
  })
  const settings = await settingsStore.getResolvedSettings()
  const runtime = createModelProfileRuntime(directory, settings, settings.modelProfiles[0]!)
  const win = new BrowserWindow({ show: true, width: 1280, height: 900, webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, preload: join(directory, 'preload.cjs')
  } })
  const database = new AssistantDatabase(join(directory, 'assistant.sqlite'))
  await database.initialize(directory)
  const project = database.listProjects()[0]!
  const header = { id: randomUUID(), title: 'Persona mention', projectId: project.id,
    runtimeSelection: { provider: 'model' as const, model: { kind: 'profile' as const, profileId } }, updatedAt: Date.now() }
  database.saveLocalConversations([{ header, messages: [{ id: randomUUID(), role: 'assistant', content: 'Persona fixture ready.', state: 'complete', createdAt: Date.now() }] }])
  const applicationSettings = new ApplicationSettingsStore(join(directory, 'application.json'))
  await applicationSettings.update({ checkUpdatesOnStartup: false, deviceSharingEnabled: true })
  const args = [win, runtime, 'CommandOrControl+Shift+Space', settingsStore,
    { getEnabledBuiltinMcpServerIds: () => [] } as never, new ContextManager(),
    { snapshot: () => ({ libraries: [], sources: [], documents: [], entities: [], relations: [], evidence: [], tasks: [] }),
      database: { externalStore: { listBindings: () => [] } }, external: { listInstances: () => [] } } as never, database,
    {} as never, async () => {}] as unknown as Parameters<typeof registerIpcHandlers>
  args[14] = applicationSettings
  args[25] = { getPending: async () => undefined } as never
  args[50] = () => sharing
  const dispose = registerIpcHandlers(...args)
  const disposeSharing = registerDeviceSharingIpc(win, sharing)
  const run = <T = unknown>(script: string): Promise<T> => win.webContents.executeJavaScript(script, true)
  const key = (keyCode: string): void => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
  }
  const click = async (selector: string): Promise<void> => {
    const point = await run<{ x: number; y: number } | null>(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null;
      e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } })()`)
    assert(point, selector)
    win.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 })
  }
  async function wait(check: () => Promise<unknown> | unknown, label: string, attempts = 400): Promise<void> {
    for (let i = 0; i < attempts; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 50)) }
    throw new Error(`Timed out: ${label}; ${await run('document.body.innerText')}`)
  }
  const messages = () => database.getConversation(header.id).messages
  const footer = `\n\n由数字分身直接回答（用户用 @ 选择；不经过 Runtime）：\n1. 分身「${persona.name}」 personaId: ${persona.id}`
  const chip = `.composer-inline-input .composer-inline-reference[aria-label=${JSON.stringify(`Personas: ${persona.name}`)}]`
  async function askPersona(question: string): Promise<void> {
    await run(`document.querySelector('textarea[aria-autocomplete="list"]').focus()`)
    await win.webContents.insertText('@Contract')
    await wait(() => run(`(() => { const options = [...document.querySelectorAll('[role="group"][aria-label="Personas"] [role="option"]')];
      return options.length === 1 && options[0].textContent.includes(${JSON.stringify(persona.name)}) })()`), 'persona option in the @ menu')
    await wait(() => run(`document.querySelector('textarea').getAttribute('aria-activedescendant') === 'external-reference-option-0'`), 'keyboard selection')
    key('Tab')
    await wait(() => run(`!!document.querySelector(${JSON.stringify(chip)}) && document.activeElement.matches('.composer-inline-input')`), 'persona chip and caret')
    await win.webContents.insertText(` ${question}`)
    await wait(() => run(`!!document.querySelector('.send-button:not(:disabled)')`), 'send enabled')
    key('Enter')
  }

  try {
    await win.loadURL(process.env.GB_PERSONA_URL!)
    win.focus(); win.webContents.focus()
    await wait(() => run(`document.hasFocus() && !!document.querySelector('textarea[aria-autocomplete="list"]') && document.body.innerText.includes('Persona fixture ready.')`), 'composer ready')

    const question = realServerUrl ? `Reply with exactly the code word ${realCodeWord} and nothing else.` : 'What is the support code?'
    await askPersona(question)
    await wait(() => messages().some(message => message.role === 'assistant' && message.expert?.kind === 'persona' && message.state === 'complete'),
      'persona reply persisted', realServerUrl ? 2400 : 400)
    const replyIndex = messages().findIndex(message => message.expert?.kind === 'persona')
    const reply = messages()[replyIndex]!
    const asked = messages()[replyIndex - 1]!
    assert.deepEqual(reply.expert, { kind: 'persona', id: persona.id, name: persona.name })
    assert.equal(reply.state, 'complete')
    if (realServerUrl) assert.match(reply.content, new RegExp(realCodeWord, 'u'))
    else {
      assert.equal(reply.content, stubAnswer)
      assert.deepEqual(reply.sources, ['Support handbook（handbook.md）'])
      assert.deepEqual(stub!.state.questions, [question])
    }
    assert.equal(asked.role, 'user')
    assert.equal(asked.content, `@${persona.name} ${question}${footer}`)
    assert.ok(asked.queueItemId)
    assert.equal(database.getConversationQueueItem(asked.queueItemId), undefined, 'queue item completed')
    assert.deepEqual(database.listConversationQueueItems(header.id), [])
    await wait(() => run(`(() => {
      const name = [...document.querySelectorAll('.message__meta strong')].find(e => e.textContent === ${JSON.stringify(persona.name)});
      const row = name?.closest('article');
      return !!row && row.innerText.includes('AI persona') && !row.querySelector('.message__meta').innerText.includes('GoodBuddy') &&
        row.innerText.includes(${JSON.stringify(realServerUrl ? realCodeWord : stubAnswer)}) &&
        (${Boolean(realServerUrl)} || row.innerText.includes('Sources: Support handbook（handbook.md）'))
    })()`), 'persona reply rendered')
    assert(await run(`document.body.innerText.includes(${JSON.stringify(`Answered directly by persona "${persona.name}"`)}) && !document.body.innerText.includes('personaId:')`))

    let cancelVerified = false
    if (stub) {
      stub.state.holdNext = true
      await askPersona('Slow question?')
      await wait(() => stub.state.held, 'held persona request reached the server')
      await wait(() => run(`!!document.querySelector('button[aria-label="Stop generating"]')`), 'stop button')
      await click('button[aria-label="Stop generating"]')
      await wait(() => messages().filter(message => message.expert?.kind === 'persona').at(-1)?.terminalStatus === 'cancelled', 'cancelled reply persisted')
      await wait(() => stub.state.aborted, 'server saw the request aborted')
      const cancelled = messages().filter(message => message.expert?.kind === 'persona').at(-1)!
      assert.equal(cancelled.state, 'error')
      await wait(() => run(`!document.querySelector('button[aria-label="Stop generating"]') && !!document.querySelector('.send-button') && document.body.innerText.includes('Task cancelled')`), 'composer idle')
      assert.deepEqual(database.listConversationQueueItems(header.id), [])
      assert.deepEqual(stub.state.questions, [question, 'Slow question?'])
      assert.deepEqual(stub.state.unexpected, [])
      cancelVerified = true
    }
    assert.equal(modelPayloads.length, 0, 'no Runtime model request')
    console.log(JSON.stringify({ personaMentionVerified: true, mode: realServerUrl ? 'real' : 'stub', cancelVerified,
      personaCatalogReads: stub?.state.personaReads, personaChats: realServerUrl ? 1 : stub!.state.questions.length,
      runtimeModelCalls: modelPayloads.length, realModelCalls: realServerUrl ? 1 : 0 }))
  } finally {
    disposeSharing(); sharing.disposePersonaRequests()
    await dispose(); await runtime.dispose(); database.close(); win.destroy()
    await close(modelServer)
    if (stub) await close(stub.server)
  }
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
