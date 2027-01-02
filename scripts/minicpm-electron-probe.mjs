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
    import { openVoiceAudio } from './src/renderer/src/voice-audio'
    window.run = async () => {
      const api = window.goodbuddy.realtimeVoice, sessionId = crypto.randomUUID()
      const connection = await api.test()
      if (!connection.every(s => s.ok)) throw Error(JSON.stringify(connection))
      await new Promise(resolve => setTimeout(resolve, 1200))
      await api.start({ sessionId })
      const stats = { frames: 0, packets: 0, played: 0, answer: '', phase: '', failed: '' }
      const audio = await openVoiceAudio({
        onAudio(pcm) { stats.frames++; api.sendAudio(sessionId, pcm) },
        onPlayed(id) { stats.played++; api.reportPlayed(sessionId, id) },
        onMicrophoneLost() { stats.failed = 'capture lost' },
        onPlaybackFailed() { stats.failed = 'playback failed' }
      })
      const unsubscribe = api.onEvent(e => {
        if (e.type === 'answer') stats.answer += e.delta
        if (e.type === 'phase') stats.phase = e.phase
        if (e.type === 'ended') stats.failed = e.message || e.reason
        if (e.type === 'audio-pcm') { stats.packets++; audio.player.playFloat32(e.utteranceId, e.pcm) }
        if (e.type === 'utterance-end') audio.player.finish(e.utteranceId)
        if (e.type === 'flush') audio.player.flush()
      })
      audio.startCapture()
      for (let i = 0; i < 75 && !stats.failed; i++) {
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (stats.answer && stats.played && stats.played === stats.packets && stats.phase === 'listening') break
      }
      unsubscribe(); audio.close(); await api.stop(sessionId, true)
      return { connection, ...stats }
    }` } })
  const main = join(dir, 'main.cjs')
  await build({ ...bundle, outfile: main, stdin: { resolveDir: process.cwd(), contents: `
    import { app, BrowserWindow, ipcMain } from 'electron'
    import { join } from 'node:path'
    import { RealtimeVoiceService } from './src/main/voice/realtime-voice-service'
    import { registerRealtimeVoiceIpc } from './src/main/voice/realtime-voice-ipc'
    import { ipcChannels } from './src/shared/ipc-channels'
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
      try {
        await win.loadFile(join(__dirname, 'index.html'))
        const s = await win.webContents.executeJavaScript('window.run()')
        console.log(JSON.stringify(s))
        if (s.failed || !s.frames || !s.answer || !s.played || s.played !== s.packets || s.phase !== 'listening') throw Error('Incomplete audio roundtrip')
      } finally { dispose() }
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
