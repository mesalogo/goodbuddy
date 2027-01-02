// node scripts/minicpm-electron-probe.mjs ws://host:8066/v1/realtime question.wav
import { build } from 'esbuild'
import electron from 'electron'
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile, copyFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const [, , url, wav] = process.argv
if (!wav || !/^wss?:\/\//.test(url)) throw new Error('Expected Realtime URL and a WAV fixture')
await access(wav)
const dir = await mkdtemp(join(tmpdir(), 'minicpm-electron-'))
const bundle = { bundle: true, platform: 'node', external: ['electron'] }
try {
  await writeFile(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="renderer.js"></script>')
  await copyFile('src/renderer/src/voice-capture-worklet.js', join(dir, 'worklet.js'))
  await build({ ...bundle, entryPoints: ['src/preload/index.ts'], outfile: join(dir, 'preload.cjs') })
  await build({ bundle: true, outfile: join(dir, 'renderer.js'), plugins: [{ name: 'worklet', setup(b) {
    b.onResolve({ filter: /voice-capture-worklet\.js\?/ }, () => ({ path: 'worklet', namespace: 'url' }))
    b.onLoad({ filter: /.*/, namespace: 'url' }, () => ({ contents: 'export default "./worklet.js"' }))
  } }], stdin: { resolveDir: process.cwd(), contents: `
    import { startVoiceSession, endVoiceSession, voiceSessionStore } from './src/renderer/src/voice-session-store'
    import { createConversationPersistence } from './src/renderer/src/conversation-persistence'
    import { createConversationStore } from './src/renderer/src/conversation-store'
    import { createLiveMessageStore } from './src/renderer/src/live-message-store'
    window.run = async () => {
      const { realtimeVoice: api, conversations } = window.goodbuddy
      const id = crypto.randomUUID()
      const store = createConversationStore([{ id, title: 'Voice probe', updatedAt: 1, messages: [] }], createLiveMessageStore())
      const persistence = createConversationPersistence({ store, api: conversations, intervalMs: 500 })
      const connection = await api.test()
      if (!connection.every(s => s.ok)) throw Error(JSON.stringify(connection))
      await new Promise(resolve => setTimeout(resolve, 1200))
      const stats = { packets: 0, answer: '', phase: '', failed: '' }
      const unsubscribe = api.onEvent(e => {
        if (e.type === 'answer') stats.answer += e.delta
        if (e.type === 'ended') stats.failed = e.message || e.reason
        if (e.type === 'audio-pcm') stats.packets++
      })
      await startVoiceSession(async () => id, n => { stats.failed = n.message }, false, persistence.appendAssistantReply)
      for (let i = 0; i < 75 && !stats.failed; i++) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        stats.phase = voiceSessionStore.getSnapshot()?.phase
        if (stats.answer && stats.packets && stats.phase === 'listening') break
      }
      unsubscribe(); endVoiceSession(true)
      await persistence.idle()
      return { connection, id, ...stats }
    }` } })
  const main = join(dir, 'main.cjs')
  await build({ ...bundle, outfile: main, stdin: { resolveDir: process.cwd(), contents: `
    import { app, BrowserWindow, ipcMain } from 'electron'
    import { join } from 'node:path'
    import { RealtimeVoiceService } from './src/main/voice/realtime-voice-service'
    import { registerRealtimeVoiceIpc } from './src/main/voice/realtime-voice-ipc'
    import { ipcChannels } from './src/shared/ipc-channels'
    import { AssistantDatabase } from './src/main/assistant/assistant-database'
    app.setPath('userData', join(__dirname, 'profile'))
    app.commandLine.appendSwitch('use-fake-device-for-media-stream')
    app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
    app.commandLine.appendSwitch('use-file-for-fake-audio-capture', process.env.PROBE_WAV + '%noloop')
    app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
    app.whenReady().then(async () => {
      const win = new BrowserWindow({ show: false, webPreferences: { preload: join(__dirname, 'preload.cjs'), backgroundThrottling: false } })
      win.webContents.setAudioMuted(true)
      const service = new RealtimeVoiceService({ get: async () => ({ provider: 'minicpm-o-5.5', speakReplies: true, bargeIn: true,
        providers: { 'minicpm-o-5.5': { realtimeUrl: process.env.PROBE_URL, voice: '', useNativeAgent: true } } }) })
      service.bind({ createConversation: async () => 'fixture', isExecuting: () => false, canUseVoiceTools: async () => false,
        send: event => win.webContents.send(ipcChannels.realtimeVoiceEvent, event) })
      const dispose = registerRealtimeVoiceIpc(ipcMain.handle.bind(ipcMain), win, service)
      const path = join(__dirname, 'assistant.sqlite')
      let db = new AssistantDatabase(path)
      let frames = 0, played = 0
      ipcMain.on(ipcChannels.realtimeVoiceAudio, () => frames++)
      ipcMain.on(ipcChannels.realtimeVoicePlayed, () => played++)
      ipcMain.handle(ipcChannels.conversationsSaveLocal, (_, batch) => db.saveLocalConversations(batch))
      try {
        await db.initialize(__dirname)
        await win.loadFile(join(__dirname, 'index.html'))
        const s = await win.webContents.executeJavaScript('window.run()')
        db.close()
        db = new AssistantDatabase(path)
        await db.initialize(__dirname)
        s.frames = frames
        s.played = played
        s.history = db.getConversation(s.id)?.messages.map(m => m.content) ?? []
        console.log(JSON.stringify(s))
        if (s.history.join('') !== s.answer.trim()) throw Error('Missing or duplicated reply in history')
        if (s.failed || !s.frames || !s.answer || !s.played || s.played !== s.packets || s.phase !== 'listening') throw Error('Incomplete audio roundtrip')
      } finally { db.close(); dispose() }
    }).then(() => app.exit(0), error => { console.error(error); app.exit(1) })` } })
  const result = spawnSync(electron, [main], { encoding: 'utf8', timeout: 240000,
    env: { ...process.env, PROBE_URL: url, PROBE_WAV: resolve(wav) } })
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  if (result.error) throw result.error
  if (result.status !== 0 || !result.stdout.includes('"played":')) throw new Error(`Electron probe exited with ${result.status} without a successful report`)
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
