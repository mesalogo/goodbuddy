import { app, BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { allowVoiceAssistantWindow } from '../../src/main/voice/voice-assistant-window'

app.setPath('userData', join(__dirname, 'profile'))
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
void app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, frame: false, width: 800, height: 900, webPreferences: { backgroundThrottling: false } })
  win.webContents.setAudioMuted(true)
  win.webContents.setWindowOpenHandler(details => allowVoiceAssistantWindow(details) ?? { action: 'deny' })
  win.webContents.on('console-message', details => { if (details.level === 'error') console.error(details.message) })
  const js = (code: string) => win.webContents.executeJavaScript(code)
  const capture = async (target: BrowserWindow, name: string): Promise<void> => {
    if (!process.env.GB_VOICE_SCREENSHOTS) return
    target.webContents.invalidate()
    await target.webContents.capturePage()
    await sleep(350)
    await writeFile(join(process.env.GB_VOICE_SCREENSHOTS, `voice-check-${name}.png`), (await target.webContents.capturePage()).toPNG())
  }
  const wait = async (condition: string): Promise<void> => {
    for (let i = 0; i < 250; i++) {
      if (await js(condition)) return
      await sleep(60)
    }
    throw Error(`Missing ${condition}: ${await js('document.body.innerText.slice(0,500)')}`)
  }
  await win.loadURL(process.env.GB_VOICE_URL!)
  await wait(`document.querySelector('[role=tab]') !== null`)
  for (const [width, theme, lang] of [[800, 'light', 'zh-CN'], [380, 'dark', 'en-US']] as const) {
    win.setContentSize(width, 900)
    await js(`document.documentElement.dataset.theme='${theme}'; window.locale('${lang}').then(()=>true)`)
    await wait(`Math.abs(innerWidth - ${width}) <= 2`)
    for (const tab of ['general', 'model', 'mcp']) {
      await js(`document.getElementById('voice-assistant-settings-tab-${tab}').click()`)
      await wait(`document.querySelector('#voice-assistant-settings-panel-${tab}:not([hidden])') !== null`)
      assert(await js(`Array.from(document.querySelectorAll('[role=tabpanel]:not([hidden]) .settings-section__title > svg')).every(icon=>icon.getBoundingClientRect().width >= 16)`))
      if (tab === 'general') {
        assert(await js(`Array.from(document.querySelectorAll('.toggle-row:not([hidden])')).filter(row=>row.offsetWidth).every(row=>{
          const sw=row.querySelector('input'); return sw.getAttribute('role')==='switch' && Math.abs(row.getBoundingClientRect().right-sw.getBoundingClientRect().right)<3
        })`))
        await js(`document.querySelector('[role=tab]').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`)
        await wait(`document.activeElement.id === 'voice-assistant-settings-tab-model'`)
        assert(await js(`parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 2`))
        await js(`document.querySelector('[role=tab]').click()`)
      } else if (tab === 'model') {
        await js(`document.querySelector('#voice-service-heading').closest('section').querySelector('button').click()`)
        await wait(`!!document.querySelector('.voice-test-steps [data-ok=false]')`)
        assert.deepEqual(await js(`Array.from(document.querySelector('#voice-assistant-settings-panel-model select').options, o=>o.text)`), ['MiniCPM-o 4.5','MiniCPM-o 5.5'])
      } else assert.equal(await js(`document.querySelectorAll('.voice-assistant-mcp li').length`), 2)
      await capture(win, `${theme}-${tab}`)
      assert.deepEqual(await js(`Array.from(document.querySelectorAll('main,.channel-application-settings,[role=tabpanel],.settings-section,.toggle-row,.voice-select')).filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth])`), [], `${theme} ${tab}`)
    }
    await js('window.begin()')
    await wait(`document.querySelector('.voice-session__answer')?.textContent.includes('蓝色海洋')`)
    await wait(`!!document.querySelector('.voice-session[data-phase=speaking]')`)
    assert(await js(`document.querySelector('.voice-session').scrollWidth <= innerWidth`))
    assert(await js(`document.querySelector('.voice-session__answer').scrollHeight > document.querySelector('.voice-session__answer').clientHeight`))
    const popup = BrowserWindow.getAllWindows().find(w => w !== win)!
    popup.setContentSize(360, 220)
    const child = (code: string) => popup.webContents.executeJavaScript(code)
    await sleep(300)
    await capture(win, `${theme}-session`)
    await capture(popup, `${theme}-popup`)
    assert.equal(await child('document.documentElement.dataset.theme'), theme)
    const layout = await child(`({text:document.querySelector('.voice-float__content').innerText.slice(0,30), width: innerWidth, body:document.body.scrollWidth, content:document.querySelector('.voice-float__content').scrollWidth})`)
    assert(Math.abs(layout.width - 360) <= 2 && layout.text.includes('蓝色海洋') && layout.body <= layout.width && layout.content <= layout.width, JSON.stringify(layout))
    await child(`document.querySelector('button[aria-pressed]').click()`)
    await wait(`!!document.querySelector('.voice-session button[aria-pressed=true]')`)
    await child(`document.querySelector('button[aria-pressed] + button').click()`)
    await wait(`!!document.querySelector('.voice-session[data-phase=listening]')`)
    await child(`document.querySelector('button.danger-ghost').click()`)
    await wait(`!document.querySelector('.voice-session')`)
    await sleep(150)
    assert(popup.isDestroyed())
  }
  console.log('VOICE_UI_OK')
}).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
