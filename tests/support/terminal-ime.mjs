import { app, BrowserWindow } from 'electron'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { error } from 'node:console'

const require = createRequire(import.meta.url)

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } })
  const web = win.webContents
  await win.loadURL('about:blank')
  for (const file of ['@xterm/xterm/css/xterm.css', '../../src/renderer/src/terminal-panel.css']) {
    await web.insertCSS(readFileSync(require.resolve(file), 'utf8'))
  }
  await web.executeJavaScript(readFileSync(require.resolve('@xterm/xterm'), 'utf8'))
  await web.executeJavaScript(`
    document.body.innerHTML = '<div class="terminal-panel" style="width:340px;margin-left:auto"><div class="terminal-panel__emulator"></div></div>'
    const term = new Terminal({cols: 38, rows: 10, fontSize: 14})
    term.open(document.querySelector('.terminal-panel__emulator'))
    let input = ''
    term.onData(data => input += data)
    term.focus()
    new Promise(resolve => term.write('line\\r\\n'.repeat(20) + 'x'.repeat(36), resolve))
  `)
  web.debugger.attach()
  const send = (method, params) => web.debugger.sendCommand(method, params)
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const measure = () => web.executeJavaScript(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const screen = document.querySelector('.xterm-screen')
    resolve({ left: screen.getBoundingClientRect().left, input,
      composition: document.querySelector('.composition-view.active')?.textContent,
      overflow: term.textarea.getBoundingClientRect().right - term.element.getBoundingClientRect().right })
  })))`)
  const { left } = await measure()
  let overflow = 0
  for (const text of ['zhong', 'zhongwen', 'zhongwenshurufa']) {
    await send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    const state = await measure()
    assert.equal(state.composition, text)
    assert.equal(state.left, left)
    assert.equal(state.input, '')
    overflow = state.overflow
  }
  assert.ok(overflow > 0, 'Composition must extend past the right edge')
  await send('Input.insertText', { text: '中文输入法' })
  const committed = await measure()
  assert.equal(committed.left, left)
  assert.equal(committed.input, '中文输入法')
  assert.equal(await web.executeJavaScript(`
    const before = term.buffer.active.viewportY
    term.scrollLines(-2)
    before - term.buffer.active.viewportY
  `), 2)
  app.exit(0)
}).catch(reason => {
  error(reason)
  app.exit(1)
})
