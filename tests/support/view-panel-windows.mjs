// Conversation windows and streaming, driven with native input. Loaded by view-panel-driver.mjs.
import { app, BrowserWindow, powerMonitor } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const menuItem = text => `[...document.querySelectorAll('[role=menuitem]')].findIndex(e => ${text}.test(e.textContent))`
const windowItem = '/独立窗口|separate window/', panelItem = '/添加到视图面板|Add to view panel/'

export function createWindowChecks(t) {
  const { js, check, record, click, key, shot, settle, waitFor, row, soft, composer, artifacts, errors } = t
  const main = () => t.win()
  const children = () => BrowserWindow.getAllWindows().filter(item => item !== main() && !item.isDestroyed())
  const on = (child, code) => child.webContents.executeJavaScript(code, true)
  const until = async (test, ms = 10_000) => {
    const end = Date.now() + ms
    while (Date.now() < end) { try { const value = await test(); if (value) return value } catch { /* closing */ } await sleep(50) }
    return undefined
  }
  const childShot = async (child, name) => { await sleep(300); writeFileSync(join(artifacts, `${name}.png`), (await child.webContents.capturePage()).toPNG()) }
  const childKey = async (child, keyCode, modifiers = []) => {
    child.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    if (keyCode === 'Return') child.webContents.sendInputEvent({ type: 'char', keyCode, modifiers })
    child.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
    await sleep(250)
  }
  const childType = async (child, text) => { for (const c of text) { child.webContents.sendInputEvent({ type: 'char', keyCode: c }); await sleep(8) } await sleep(150) }
  const childClick = async (child, selector, index = 0) => {
    child.focus(); child.webContents.focus()
    const find = () => on(child, `(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!e) return null; e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect(), x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2), top = document.elementFromPoint(x, y); return { x, y, hit: e.contains(top), top: top?.className?.toString().slice(0, 80) } })()`)
    let point = await find()
    if (point && !point.hit) {
      // Message actions take clicks only while the pointer is over their message.
      child.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y })
      await sleep(200)
      point = await find()
    }
    if (!point) throw new Error(`Child: missing ${selector}`)
    if (!point.hit) throw new Error(`Child: covered ${selector} by ${point.top}`)
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) child.webContents.sendInputEvent({ type, x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await sleep(300)
  }
  const fromMenu = async (title, item) => {
    await js(`(() => { const r = document.querySelectorAll('.conversation-row')[0]; return true })()`)
    const index = await row(title)
    await js(`document.querySelectorAll('button.conversation-item')[${index}].parentElement.querySelector('.conversation-more').scrollIntoView({ block: 'nearest' })`)
    const more = await js(`[...document.querySelectorAll('.conversation-more')].indexOf(document.querySelectorAll('button.conversation-item')[${index}].parentElement.querySelector('.conversation-more'))`)
    await click('button.conversation-item', { index, at: [0.3, 0.5] }).catch(() => {})
    await click('.conversation-more', { index: more })
    await shot(`menu-${title.replace(' ', '-')}`)
    await click('[role=menuitem]', { index: await js(menuItem(item)) })
  }
  const openWindow = async title => {
    const before = new Set(children())
    await fromMenu(title, windowItem)
    const child = await until(() => children().find(item => !before.has(item)))
    if (!child) throw new Error('No window')
    // Other windows of the desktop must not cover it: Chromium stops drawing covered windows.
    child.setAlwaysOnTop(true, 'screen-saver')
    child.webContents.on('console-message', event => { if (event.level === 'error') errors.push('child: ' + event.message.slice(0, 300)) })
    check('window becomes visible', Boolean(await until(() => child.isVisible(), 5_000)))
    await until(() => on(child, "document.querySelectorAll('article.message').length > 0"))
    await sleep(500)
    return child
  }
  const look = child => on(child, `(() => { const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) };
    const root = document.querySelector('.conversation-detached-root'), text = document.querySelector('.composer__input textarea');
    return { title: document.title, size: [innerWidth, innerHeight], root: box(root), messages: document.querySelectorAll('article.message').length, chat: box(document.querySelector('.chat')), composer: box(document.querySelector('.composer')), textarea: box(text), send: box(document.querySelector('.composer__submit-actions .send-button')),
      font: getComputedStyle(document.body).fontFamily.slice(0, 60), background: getComputedStyle(root).backgroundColor, overflow: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight], theme: document.documentElement.dataset.theme, value: text?.value, menu: null,
      bottom: (e => e && Math.round(e.scrollHeight - e.scrollTop - e.clientHeight))(document.querySelector('.chat')) } })()`)
  const textLength = child => on(child, "[...document.querySelectorAll('article.message')].at(-1)?.textContent.length ?? 0")
  const rate = async (child, ms = 3_000) => {
    const [before, after, frames] = [await textLength(child), 0, on(child, `new Promise(done => { let n = 0; const start = performance.now(); const f = () => { n += 1; if (performance.now() - start < ${ms}) requestAnimationFrame(f); else done(n) }; requestAnimationFrame(f); setTimeout(() => done(n), ${ms} + 500) })`)]
    const count = await frames
    return { framesPerSecond: Math.round(count / (ms / 1000)), grown: await textLength(child) - before, after }
  }

  async function windowMode() {
    let child
    await soft('open from the list menu', async () => {
      child = await openWindow('Session 01')
      child.setContentSize(900, 660)
      await sleep(300)
      const state = await look(child)
      check('window shows the whole conversation', state.messages > 2 && /Session 01/.test(state.title), state)
      check('window is laid out without overflow', state.root?.[2] === state.size[0] && state.root[3] === state.size[1] && state.overflow[0] <= 0 && state.overflow[1] <= 0, state)
      check('input and send button are inside', state.send && state.send[0] + state.send[2] <= state.size[0] && state.send[1] + state.send[3] <= state.size[1], state.send)
      check('starts at the latest message', state.bottom !== null && state.bottom < 4, state.bottom)
      const fonts = await until(() => on(child, "document.fonts.load('14px \"Inter Variable\"', 'abc').then(l => l.length && l.every(f => f.status === 'loaded') && l.map(f => f.family))"), 5_000)
      check('bundled font loads in the window', Boolean(fonts), fonts ?? await on(child, "[...document.fonts].map(f => [f.family, f.status])"))
      await childShot(child, 'w1-window')
      await shot('w1-main')
      check('main window explains where it is', await js("!!document.querySelector('.conversation-detached-notice') && getComputedStyle(document.querySelector('.composer-wrap')).display === 'none'"))
    })
    await soft('keyboard', async () => {
      await childClick(child, composer)
      await childType(child, 'view-stream:25 first')
      await childKey(child, 'Return', ['shift'])
      await childType(child, 'second')
      check('Shift+Enter adds a line', /first\nsecond$/.test((await look(child)).value), (await look(child)).value)
      await childKey(child, 'R', ['control'])
      await sleep(400)
      check('Ctrl+R does not empty the window', Boolean((await look(child)).root))
    })
    await soft('streaming', async () => {
      await childKey(child, 'Return')
      check('Enter sends and clears the input', Boolean(await until(async () => { const s = await look(child); return s.value === '' && s.send })), await look(child))
      check('answer arrives', Boolean(await until(async () => await textLength(child) > 300, 15_000)))
      await childClick(child, composer)
      await childType(child, 'kept while running')
      record('rate, main visible', await rate(child))
      await childShot(child, 'w2-streaming')
      main().hide()
      await sleep(1_500)
      const hidden = await rate(child)
      check('keeps up with the main window hidden', hidden.framesPerSecond > 30 && hidden.grown > 600, hidden)
      check('stays at the end while streaming', (await look(child)).bottom < 60, (await look(child)).bottom)
      main().showInactive()
      main().setBounds(child.getBounds())
      child.moveTop()
      await sleep(1_500)
      const covered = await rate(child)
      check('keeps up with the main window covered', covered.framesPerSecond > 30 && covered.grown > 600, covered)
      main().setContentSize(1280, 800)
      await childClick(child, '.send-button--stop')
      check('stop works from the window', Boolean(await until(() => on(child, "!document.querySelector('.send-button--stop')"), 8_000)))
      check('typed text survives', (await look(child)).value === 'kept while running', (await look(child)).value)
    })
    // Every menu of the input: in this window, inside it, in front, closed by Escape.
    const menus = async size => {
      const popup = async (name, trigger, selector, index = 0) => {
        await soft(`${name} at ${size}`, async () => {
          const seen = await on(child, 'document.visibilityState')
          if (seen !== 'visible') record(`${name} at ${size} while`, { seen, session: powerMonitor.getSystemIdleState(60), idle: powerMonitor.getSystemIdleTime() })
          await childClick(child, trigger, index)
          await sleep(300)
          const found = await on(child, `(() => { const m = [...document.querySelectorAll('${selector}')].find(e => e.getBoundingClientRect().width > 0); if (!m) return null; const r = m.getBoundingClientRect(), t = document.querySelectorAll('${trigger}')[${index}].getBoundingClientRect();
            const at = (x, y) => { const h = document.elementFromPoint(x, y); return m.contains(h) || (h?.className?.toString().slice(0, 60) ?? 'nothing') };
            return { box: [r.x, r.y, r.width, r.height].map(Math.round), trigger: [t.x, t.y, t.width, t.height].map(Math.round), window: [innerWidth, innerHeight], front: [at(r.x + r.width / 2, r.y + 8), at(r.x + r.width / 2, r.bottom - 8)], page: [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight] } })()`)
          await childShot(child, `c-${name.replace(/\W+/g, '-')}-${size}`)
          const [x, y, width, height] = found?.box ?? []
          check(`${name} at ${size} opens inside and in front`, Boolean(found) && x >= 0 && y >= 0 && x + width <= found.window[0] && y + height <= found.window[1] && found.front.every(v => v === true) && found.page.every(v => v <= 0), found)
          check(`${name} at ${size} is not in the main window`, await js(`![...document.querySelectorAll('${selector}')].some(e => e.getBoundingClientRect().width > 0)`))
          await childKey(child, 'Escape')
          check(`${name} at ${size} closes with Escape`, await on(child, `![...document.querySelectorAll('${selector}')].some(e => e.getBoundingClientRect().width > 0)`))
        })
      }
      await popup('attachment picker', '[popovertarget="composer-attachment-picker"]', '#composer-attachment-picker')
      await popup('role', '.composer-picker--chip > .model-button', '.composer-picker__menu')
      await popup('sources', '.composer__options-trigger', '#composer-options')
      await popup('runtime options', '.composer__options-trigger', '#composer-runtime-options', 1)
      check(`runtime options at ${size} need no sideways scrolling`, await on(child, "(() => { const m = document.querySelector('#composer-runtime-options'); const was = m.hidden; m.hidden = false; const over = m.scrollWidth - m.clientWidth; m.hidden = was; return over <= 0 })()"))
      await popup('model', '.composer__configuration > .runtime-picker > .model-button', '.runtime-picker__menu--columns')
    }
    await soft('full input', async () => {
      await childShot(child, 'c0-input')
      await menus('900')
      await childClick(child, composer)
      await childType(child, ' ')
      child.webContents.sendInputEvent({ type: 'keyDown', keyCode: '2', modifiers: ['shift'] })
      child.webContents.sendInputEvent({ type: 'char', keyCode: '@' })
      child.webContents.sendInputEvent({ type: 'keyUp', keyCode: '2', modifiers: ['shift'] })
      const mention = await until(() => on(child, "(() => { const m = document.querySelector('.external-reference-menu'); if (!m) return null; const r = m.getBoundingClientRect(); return { box: [r.x, r.y, r.width, r.height].map(Math.round), front: m.contains(document.elementFromPoint(r.x + r.width / 2, r.y + 10)) } })()"), 3_000)
      check('@ menu opens in the window', Boolean(mention?.front) && mention.box[1] >= 0, mention)
      await childShot(child, 'c1-mention')
      await childKey(child, 'Escape')
      check('Escape closes only the @ menu', await on(child, "!document.querySelector('.external-reference-menu')") && children().includes(child))
      await childKey(child, 'Backspace'); await childKey(child, 'Backspace')
      check('draft is as before', (await look(child)).value === 'kept while running', (await look(child)).value)
      await childClick(child, '.composer-picker--chip > .model-button')
      const before = await on(child, "document.querySelector('.composer-picker--chip > .model-button').textContent")
      await childClick(child, '.composer-picker__menu [role=menuitemradio]', 1)
      const role = await on(child, "document.querySelector('.composer-picker--chip > .model-button').textContent")
      check('role changes', role !== before, [before, role])
      await childClick(child, '.composer-picker--chip > .model-button')
      await childClick(child, '.composer-picker__menu [role=menuitemradio]', 0)
      await on(child, `(() => { const data = new DataTransfer(); const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0)); data.items.add(new File([bytes], 'p.png', { type: 'image/png' }));
        const e = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }); document.querySelector(${JSON.stringify(composer)}).dispatchEvent(e); return true })()`)
      check('pasted image is attached here', Boolean(await until(() => on(child, "document.querySelectorAll('.context-list .context-chip').length === 1"), 8_000)), await on(child, "document.querySelector('.composer-meta__error')?.textContent ?? null"))
      await childShot(child, 'c2-attached')
      check('and not in the main window', await js("document.querySelectorAll('.context-list .context-chip').length === 0"))
      await childClick(child, '.context-list .attachment-action', await on(child, "document.querySelectorAll('.context-list .attachment-action').length - 1"))
      check('attachment can be removed', Boolean(await until(() => on(child, "document.querySelectorAll('.context-list .context-chip').length === 0"), 5_000)))
    })
    await soft('dragged width', async () => {
      child.setContentSize(520, 420)
      await sleep(500)
      const state = await look(child)
      check('small window still works', state.overflow[0] <= 0 && state.overflow[1] <= 0 && state.send[1] + state.send[3] <= state.size[1], state)
      await childShot(child, 'w3-small')
      await menus('520')
    })
    await soft('close and reopen', async () => {
      const area = { x: 140, y: 90, width: 760, height: 560 }
      child.setBounds(area)
      await sleep(600)
      const top = "(() => { const c = document.querySelector('.chat'), y = c.getBoundingClientRect().top; return [...c.querySelectorAll('.message-window-row')].find(e => e.getBoundingClientRect().bottom > y + 1)?.dataset.messageId })()"
      const last = await on(child, "[...document.querySelectorAll('.message-window-row')].at(-1)?.dataset.messageId")
      const rows = "(() => { const c = document.querySelector('.chat'), y = c.getBoundingClientRect().top; return { scrollTop: c.scrollTop, padding: getComputedStyle(c).paddingTop, rows: [...c.querySelectorAll('.message-window-row')].map(e => [e.dataset.messageId?.slice(0, 4), Math.round(e.getBoundingClientRect().top - y), Math.round(e.getBoundingClientRect().height)]) } })()"
      const place = await on(child, "(() => { const r = document.querySelector('.chat').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] })()")
      const samples = []
      for (let n = 0; n < 400 && (n < 12 || await on(child, top) === last); n += 1) { child.webContents.sendInputEvent({ type: 'mouseWheel', x: place[0], y: place[1], deltaX: 0, deltaY: 300, canScroll: true }); await sleep(40); if (n < 12 || n % 40 === 0) samples.push([n, await on(child, "Math.round(document.querySelector('.chat').scrollTop)")]) }
      record('wheel', { samples, state: await on(child, "new Promise(done => { let n = 0, f = () => { n += 1; requestAnimationFrame(f) }; requestAnimationFrame(f); window.__wheels = 0; document.addEventListener('wheel', () => { window.__wheels += 1 }, { passive: true, capture: true }); setTimeout(() => done({ frames: n, visible: document.visibilityState, focus: document.hasFocus() }), 500) })"), focused: child.isFocused(), onScreen: child.isVisible(), session: powerMonitor.getSystemIdleState(60), idle: powerMonitor.getSystemIdleTime() })
      child.webContents.sendInputEvent({ type: 'mouseWheel', x: place[0], y: place[1], deltaX: 0, deltaY: 300, canScroll: true }); await sleep(500)
      record('wheel arrives', await on(child, "[window.__wheels, Math.round(document.querySelector('.chat').scrollTop)]"))
      await sleep(500)
      const reading = await on(child, top)
      record('after the wheel', await on(child, `(() => { const c = document.querySelector('.chat'), h = document.elementFromPoint(${place[0]}, ${place[1]}); return { scrollTop: c.scrollTop, scrollHeight: c.scrollHeight, height: c.clientHeight, under: h?.className?.toString().slice(0, 60), rows: [...c.querySelectorAll('.message-window-row')].map(e => [e.dataset.messageId?.slice(0, 4), Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().height)]), focus: document.activeElement?.className?.toString().slice(0, 60) } })()`))
      await childShot(child, 'c3-scrolled')
      const was = (await on(child, rows)).rows.find(r => r[0] === reading.slice(0, 4))[1]
      child.close()
      check('closing gives the conversation back', Boolean(await until(() => js("!document.querySelector('.conversation-detached-notice') && getComputedStyle(document.querySelector('.composer-wrap')).display !== 'none'"))))
      await sleep(500)
      const place2 = await js(rows), mine = place2.rows.find(r => r[0] === reading.slice(0, 4)), covered = await js("Math.round(document.querySelector('.topbar').getBoundingClientRect().bottom - document.querySelector('.chat').getBoundingClientRect().top)")
      check('main window continues at the message read in the window', reading !== last && Boolean(mine) && mine[1] - was >= Math.max(0, covered) && mine[1] - was <= Math.max(0, covered) + 20, { was, now: mine?.[1], covered })
      record('main rows', await js(rows))
      check('draft came along', await js(`document.querySelector(${JSON.stringify(composer)}).value`) === 'kept while running', await js(`document.querySelector(${JSON.stringify(composer)}).value`))
      child = await openWindow('Session 01')
      const bounds = child.getBounds()
      check('window remembers its place', Object.keys(area).every(k => Math.abs(area[k] - bounds[k]) <= 2), bounds)
    })
    await soft('rich content', async () => {
      const second = await openWindow('Session 02')
      second.setContentSize(1000, 760)
      await until(() => on(second, "!!document.querySelector('.message-html-preview iframe')"))
      await sleep(1_500)
      await childShot(second, 'w4-rich')
      const viewer = async (name, button, dialog) => {
        await childClick(second, button)
        check(`${name} opens in its own window`, await on(second, `!!document.querySelector('${dialog}')`) && !await js(`!!document.querySelector('${dialog}')`))
        check(`${name} takes the focus`, await on(second, `document.querySelector('${dialog}')?.contains(document.activeElement)`))
        check(`${name} leaves the main window usable`, await js("!document.querySelector('.app-shell').inert"))
        await childShot(second, `w5-${name}`)
        await childKey(second, 'Escape')
        check(`${name} closes with Escape`, await on(second, `!document.querySelector('${dialog}')`))
      }
      await viewer('html', '.message-html-preview__actions button:nth-child(2)', '.html-preview-viewer')
      const mermaid = await on(second, "[...document.querySelectorAll('button')].findIndex(b => /放大|全屏|大图|viewer|enlarge|expand/i.test(b.getAttribute('aria-label') ?? '') && !b.closest('.message-html-preview'))")
      record('mermaid button', await on(second, "[...document.querySelectorAll('[class*=mermaid] button')].map(b => b.getAttribute('aria-label'))"))
      if (mermaid >= 0) {
        await childClick(second, 'button', mermaid)
        check('mermaid opens in its own window', await on(second, "!!document.querySelector('[aria-modal=true]')") && !await js("!!document.querySelector('[aria-modal=true]')"))
        await childShot(second, 'w5-mermaid')
        await childKey(second, 'Escape')
      }
      const copied = await on(second, "(() => { const p = document.querySelector('article.message .message__body p, article.message .message__body'); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); const data = new DataTransfer(); const e = new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }); p.dispatchEvent(e); return { handled: e.defaultPrevented, text: data.getData('text/plain').slice(0, 80), selected: s.toString().slice(0, 80) } })()")
      check('selected text can be copied', copied.handled ? copied.text.length > 0 : copied.selected.length > 0, copied)
      const url = second.webContents.getURL()
      await childClick(second, 'article.message a[href]').catch(error => record('link', error.message))
      check('links do not navigate the window', second.webContents.getURL() === url && await on(second, "!!document.querySelector('.conversation-detached-root')"))
      check('two windows at once', children().length === 2, children().length)
      second.close()
      await until(() => children().length === 1)
    })
    await soft('theme', async () => {
      const before = await on(child, "getComputedStyle(document.querySelector('.conversation-detached-root')).backgroundColor")
      await js("document.documentElement.dataset.theme = 'dark'; true")
      await sleep(400)
      const after = await on(child, "getComputedStyle(document.querySelector('.conversation-detached-root')).backgroundColor")
      check('theme follows the main window', before !== after, [before, after])
      await childShot(child, 'w6-dark')
      await js("document.documentElement.dataset.theme = 'light'; true")
    })
    await soft('with the panel', async () => {
      main().show(); main().focus()
      await key('G', ['control'])
      await waitFor("!!document.querySelector('.conversation-view-canvas')")
      await key('G', ['control'])
      await fromMenu('Session 05', panelItem)
      await waitFor("!!document.querySelector('.conversation-view-canvas')")
      await sleep(500)
      check('list menu adds to the panel', await js("[...document.querySelectorAll('.conversation-view-cell')].some(c => c.dataset.active === 'true' && c.querySelector('strong')?.textContent === 'Session 05')"), await js("[...document.querySelectorAll('.conversation-view-cell strong')].map(e => e.textContent)"))
      await shot('w7-panel')
      const count = children().length
      await click('.conversation-view-cell[data-active="true"] .conversation-view-cell__header > button[aria-haspopup="menu"]')
      await click('[role=menuitem]', { index: await js(menuItem(windowItem)) })
      const added = await until(() => children().length === count + 1)
      check('cell menu opens a window', Boolean(added), children().length)
      await sleep(600)
      check('its cell keeps the place', await js("!!document.querySelector('.conversation-view-cell .conversation-detached-notice')"))
      await shot('w8-panel-detached')
      main().focus()
      await sleep(300)
      await click('.conversation-view-cell .conversation-detached-notice button')
      check('show window brings it to the front', Boolean(await until(() => children().some(c => c.isFocused()), 3_000)) && children().length === count + 1, children().map(c => c.isFocused()))
      main().focus()
      await sleep(300)
      await click('.conversation-view-cell .conversation-detached-notice button', { index: 1 })
      check('returning closes the window', Boolean(await until(() => children().length === count)), children().length)
      await sleep(400)
      check('conversation is back in its cell', await js("!document.querySelector('.conversation-view-cell .conversation-detached-notice') && [...document.querySelectorAll('.conversation-view-cell')].some(c => c.querySelector('strong')?.textContent === 'Session 05' && c.querySelectorAll('article.message').length > 0)"))
      await key('G', ['control'])
    })
    await soft('note and edit', async () => {
      const own = await openWindow('Session 06')
      const area = { x: 180, y: 110, width: 820, height: 620 }
      own.setBounds(area)
      await sleep(600)
      const action = (role, label) => on(own, `(() => { const all = [...document.querySelectorAll('article.message .message__actions button')], own = all.filter(b => ${label}.test(b.getAttribute('aria-label') ?? '')); return all.indexOf(own.at(-1)) })()`)
      const actions = 'article.message .message__actions button'
      await childClick(own, actions, await action('assistant', '/加入笔记|Add to note/i'))
      check('note form opens in the window', Boolean(await until(() => on(own, "!!document.querySelector('.note-capture-dialog textarea')"))) && !await js("!!document.querySelector('.note-capture-dialog')"))
      check('note form has the focus and fits', await on(own, "(() => { const d = document.querySelector('.note-capture-dialog'), r = d.getBoundingClientRect(); return d.contains(document.activeElement) && r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight })()"))
      await childShot(own, 'n1-note')
      const notes = await js('window.goodbuddy.magicNotes ? true : false')
      record('note buttons', await on(own, "[...document.querySelectorAll('.note-capture-dialog button')].map(b => [b.textContent || b.getAttribute('aria-label'), b.className, b.disabled])"))
      await childKey(own, 'Escape')
      await sleep(300)
      record('after Escape in the note form', { notes, open: await on(own, "!!document.querySelector('.note-capture-dialog')") })
      if (await on(own, "!!document.querySelector('.note-capture-dialog')")) await childClick(own, '.note-capture-dialog button', await on(own, "[...document.querySelectorAll('.note-capture-dialog button')].findIndex(b => /取消|Cancel/i.test(b.textContent || b.getAttribute('aria-label')))"))
      check('note form closes', Boolean(await until(() => on(own, "!document.querySelector('.note-capture-dialog')"), 3_000)))
      // Editing leaves a branch, which takes the place of the window.
      const others = new Set(children()), bounds = own.getBounds()
      const cells = await js("localStorage.getItem('goodbuddy.conversation-view-layout.v1')")
      await childClick(own, actions, await action('user', '/编辑|Edit/i'))
      check('edit form opens in the window', Boolean(await until(() => on(own, "!!document.querySelector('#message-edit-title')"))) && !await js("!!document.querySelector('#message-edit-title')"))
      await childShot(own, 'n2-edit')
      await childType(own, ' view-stream:3 edited')
      await childClick(own, '.custom-task-dialog__actions .primary-button')
      const branch = await until(() => children().find(item => !others.has(item)))
      check('the branch opens in a window', Boolean(branch))
      check('the edited window closes', Boolean(await until(() => own.isDestroyed())))
      if (!branch) return
      branch.setAlwaysOnTop(true, 'screen-saver')
      await until(() => branch.isVisible())
      const now = branch.getBounds()
      check('the branch keeps place and size', Object.keys(bounds).every(k => Math.abs(now[k] - bounds[k]) <= 2), { bounds, now })
      check('the edited message is answered there', Boolean(await until(() => on(branch, "[...document.querySelectorAll('article.message')].some(m => /edited/.test(m.textContent)) && /Streaming paragraph/.test([...document.querySelectorAll('article.message')].at(-1).textContent)"), 15_000)))
      const cellsNow = await js("localStorage.getItem('goodbuddy.conversation-view-layout.v1')")
      check('the branch does not enter the panel', Boolean(cells) && cellsNow === cells, { before: cells, after: cellsNow })
      await childShot(branch, 'n3-branch')
      await until(() => on(branch, "!document.querySelector('.send-button--stop')"), 10_000)
      branch.close()
      await until(() => branch.isDestroyed())
    })
    await soft('reload', async () => {
      check('a window is open before the reload', children().length > 0, children().length)
      await t.reload()
      check('main reload closes the windows', children().length === 0, children().length)
      await openWindow('Session 03')
    })
    // Pages and dialogs that exist once open in the main window, even when that was hidden.
    await soft('handing over', async () => {
      const own = children()[0]
      own.setContentSize(900, 660)
      const handed = async (name, act, shown) => {
        await soft('handing over ' + name, async () => {
          main().hide()
          await sleep(500)
          await act()
          const ok = await until(async () => main().isVisible() && await js(shown), 15_000)
          check(name + ' shows in the main window', Boolean(ok), { visible: main().isVisible(), focused: main().isFocused() })
          check(name + ' leaves the window open', children().includes(own))
          await shot('h-' + name)
          await childShot(own, 'h-' + name + '-window')
        })
      }
      await on(own, `(() => { const data = new DataTransfer(); const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0)); data.items.add(new File([bytes], 'p.png', { type: 'image/png' }));
        document.querySelector(${JSON.stringify(composer)}).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); return true })()`)
      await until(() => on(own, "!!document.querySelector('.context-list .message-image-button')"), 8_000)
      await childClick(own, '.context-list .message-image-button')
      check('image opens in its own window', Boolean(await until(() => on(own, "!!document.querySelector('.image-viewer-dialog')"))) && !await js("!!document.querySelector('.image-viewer-dialog')"))
      await childShot(own, 'h-image')
      await childKey(own, 'Escape')
      check('image viewer closes', await on(own, "!document.querySelector('.image-viewer-dialog')"))
      await handed('settings', async () => {
        await childClick(own, '.composer__configuration > .runtime-picker > .model-button')
        await childClick(own, '.runtime-picker__manage')
      }, "!!document.querySelector('.settings-panel')")
      await key('Escape')
      record('settings after Escape', await js("!!document.querySelector('.settings-panel')"))
      // Only the terminal client: the browser one would open the browser of this computer.
      await childClick(own, '.composer__options-trigger', 1)
      const terminal = await on(own, "[...document.querySelectorAll('button')].findIndex(b => /终端|terminal/i.test(b.getAttribute('aria-label') ?? '') && b.getBoundingClientRect().width > 0)")
      record('runtime option buttons', await on(own, "[...document.querySelectorAll('#composer-runtime-options button')].map(b => b.getAttribute('aria-label') ?? b.textContent)"))
      if (terminal < 0) record('terminal client', 'not offered by this Runtime')
      else await handed('terminal', () => childClick(own, 'button', terminal), "[...document.querySelectorAll('#assistant-sidebar .xterm')].some(e => e.getBoundingClientRect().width > 100)")
      record('window notices', await on(own, "[...document.querySelectorAll('[role=alert], [role=status]')].map(e => e.textContent.slice(0, 200)).filter(Boolean)"))
    })
  }

  async function streamMode() {
    main().setContentSize(1600, 1000)
    await sleep(500)
    const measure = async ms => js(`new Promise(done => { const gaps = [], tasks = []; let last = performance.now(); const start = last;
      const observer = new PerformanceObserver(list => { for (const e of list.getEntries()) tasks.push(Math.round(e.duration)) }); observer.observe({ entryTypes: ['longtask'] });
      const chars = () => [...document.querySelectorAll('.conversation-view-cell__body, .chat')].reduce((n, e) => n + e.textContent.length, 0); const before = chars();
      const frame = now => { gaps.push(now - last); last = now; if (now - start < ${ms}) requestAnimationFrame(frame); else { observer.disconnect(); gaps.sort((a, b) => a - b); const at = q => Math.round(gaps[Math.floor((gaps.length - 1) * q)] * 10) / 10;
        done({ frames: gaps.length, fps: Math.round(gaps.length / (${ms} / 1000)), p50: at(.5), p95: at(.95), p99: at(.99), max: at(1), longTasks: tasks.length, longTotal: tasks.reduce((a, b) => a + b, 0), longest: Math.max(0, ...tasks), grown: chars() - before }) } }; requestAnimationFrame(frame) })`)
    const typing = async () => {
      await click(composer)
      await js(`(() => { window.__lat = []; const e = document.querySelector(${JSON.stringify(composer)}); window.__on = event => { const at = event.timeStamp; requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => window.__lat.push(performance.now() - at); c.port2.postMessage(0) }) }; e.addEventListener('input', window.__on); return true })()`)
      for (let n = 0; n < 40; n += 1) { main().webContents.sendInputEvent({ type: 'char', keyCode: 'a' }); await sleep(50) }
      return js(`(() => { document.querySelector(${JSON.stringify(composer)}).removeEventListener('input', window.__on); const l = window.__lat.sort((a, b) => a - b); return { n: l.length, p50: Math.round(l[Math.floor(l.length * .5)]), p95: Math.round(l[Math.floor(l.length * .95)]), max: Math.round(l.at(-1)) } })()`)
    }
    const dragged = async name => {
      const bug = main().webContents.debugger
      if (!bug.isAttached()) bug.attach('1.3')
      await bug.sendCommand('Performance.enable'); await bug.sendCommand('Profiler.enable'); await bug.sendCommand('Profiler.setSamplingInterval', { interval: 500 })
      const metrics = async () => Object.fromEntries((await bug.sendCommand('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
      const divider = await js("(() => { const r = document.querySelector('.conversation-view-divider--horizontal').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height * 0.15)] })()")
      const mouse = (type, x, y) => main().webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] })
      const before = await metrics(); await bug.sendCommand('Profiler.start')
      const running = measure(3_000)
      mouse('mouseDown', ...divider)
      for (let n = 1; n <= 160; n += 1) { mouse('mouseMove', divider[0] + Math.round(Math.sin(n / 12) * 70), divider[1]); await sleep(16) }
      const x = await js("Math.round(document.querySelector('.conversation-view-divider--horizontal').getBoundingClientRect().x)")
      // Escape puts the divider back, so every measurement starts from the same layout.
      main().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); main().webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' }); await sleep(100)
      mouse('mouseUp', ...divider)
      record(name, { ...await running, moved: x - divider[0] })
      const { profile } = await bug.sendCommand('Profiler.stop'), after = await metrics()
      record(name + ' cost ms', Object.fromEntries(['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount', 'Nodes'].map(k => [k, Math.round((after[k] - before[k]) * (/Duration/.test(k) ? 1000 : 1))])))
      const nodes = new Map(profile.nodes.map(n => [n.id, n])), self = new Map(), total = new Map(), parent = new Map()
      for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
      const label = n => n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop() + ':' + (n.callFrame.lineNumber + 1) + ':' + (n.callFrame.columnNumber + 1)
      profile.samples.forEach((id, i) => { const d = (profile.timeDeltas[i] ?? 0) / 1000; const l = label(nodes.get(id)); self.set(l, (self.get(l) ?? 0) + d); const seen = new Set(); for (let at = id; at !== undefined; at = parent.get(at)) { const k = label(nodes.get(at)); if (!seen.has(k)) { seen.add(k); total.set(k, (total.get(k) ?? 0) + d) } } })
      const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => Math.round(v) + ' ' + k)
      writeFileSync(join(artifacts, name.replace(/\W+/g, '-') + '-profile.txt'), 'SELF\n' + top(self, 25).join('\n') + '\n\nTOTAL\n' + top(total, 60).join('\n'))
    }
    const send = async text => { await click(composer); await t.type(text); main().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' }); main().webContents.sendInputEvent({ type: 'char', keyCode: 'Return' }); main().webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' }); await settle(200) }
    await t.openFromList('Session 14')
    record('idle, one conversation', await measure(3_000))
    await send('view-stream:14 one')
    await sleep(3_000)
    record('one stream', await measure(6_000))
    record('one stream, typing', await typing())
    await sleep(4_000)
    await key('G', ['control'])
    await waitFor("!!document.querySelector('.conversation-view-canvas')")
    await click('.conversation-view-toolbar__presets button:nth-child(3)')
    await t.fillEmptyCells()
    record('idle, nine cells', await measure(3_000))
    await dragged('idle nine cells, dragging a divider')
    const count = await js("document.querySelectorAll('.conversation-view-cell').length")
    for (let n = 0; n < count; n += 1) {
      await click('.conversation-view-tab:first-child', { index: n })
      await send('view-stream:75 nine')
    }
    await sleep(2_000)
    const running = "document.querySelectorAll('.conversation-view-cell__title .conversation-view-status--running').length"
    const dots = await js(`(() => {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const running = [...document.querySelectorAll('.conversation-view-cell__title .conversation-view-status--running')];
      return { reduced, animations: running.map(dot => getComputedStyle(dot).animationName) };
    })()`)
    check('all nine cells show running status regardless of focus and respect motion preferences',
      count === 9 && dots.animations.length === count && dots.animations.every(name => name === (dots.reduced ? 'none' : 'pulse')), dots)
    record('running cells', { cells: count, running: await js(running), statuses: await js("[...document.querySelectorAll('.conversation-view-status')].length") })
    record('nine streams', await measure(8_000))
    await shot('s1-nine')
    record('nine streams, typing', await typing())
    await dragged('nine streams, dragging a divider')
    record('still running', await js(running))
    record('memory MB', app.getAppMetrics().map(m => [m.type, Math.round(m.memory.workingSetSize / 1024)]))
    await shot('s2-nine-end')
  }
  return { windowMode, streamMode }
}
