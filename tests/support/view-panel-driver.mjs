// Drives the real app through the view panel with native input. Started by build/run-view-panel-check.cjs.
import { app } from 'electron'
import console from 'node:console'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout } from 'node:timers'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { createComposerChecks } from './view-panel-composer.mjs'
import { createWindowChecks } from './view-panel-windows.mjs'

const { GB_CHECK_RUN: run, GB_CHECK_ARTIFACTS: artifacts, GB_CHECK_ROOT: root, GB_CHECK_MODE: mode } = process.env
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
app.setAppPath(root)
app.setName(manifest.name)
app.setVersion(manifest.version)
app.setPath('userData', join(run, 'profile'))
app.setPath('sessionData', join(run, 'session'))
app.setAppLogsPath(join(run, 'logs'))
app.commandLine.appendSwitch('force-device-scale-factor', '1')
// Otherwise windows covered by others on the desktop stop drawing and take no input.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const results = []
let failed = 0
const errors = []
let win
const record = (name, value) => { results.push({ name, value }); console.log(`[${name}]`, JSON.stringify(value)) }
const check = (name, ok, detail) => { if (!ok) failed += 1; record(ok ? `PASS ${name}` : `FAIL ${name}`, detail ?? null) }

app.on('browser-window-created', (_event, created) => {
  if (win) return
  win = created
  created.webContents.on('console-message', event => {
    if (event.level === 'error' && !event.message.startsWith("Loading the font 'data:font/")) errors.push(event.message.slice(0, 400) + ' @ ' + (event.frame?.url ?? '').slice(-60) + ' name=' + (event.frame?.name ?? '') + ' ' + (event.sourceId ?? '').slice(-60))
  })
})
await import(pathToFileURL(join(root, 'out', 'main', 'index.js')).href)

const js = code => win.webContents.executeJavaScript(code, true)
const settle = async (ms = 250) => { await js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))'); await sleep(ms) }
async function waitFor(code, timeoutMs = 15_000) {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    try { if (await js(code)) return } catch { /* reloading */ }
    await sleep(30)
  }
  throw new Error(`Timeout: ${code}`)
}
async function shot(name) {
  await settle()
  writeFileSync(join(artifacts, `${name}.png`), (await win.webContents.capturePage()).toPNG())
}
async function click(selector, { count = 1, index = 0, at = [0.5, 0.5] } = {}) {
  win.show(); win.focus(); win.webContents.focus()
  const point = await js(`(() => { const e = document.querySelectorAll(${JSON.stringify(selector)})[${index}]; if (!e) return null;
    const r = e.getBoundingClientRect(); const x = Math.round(r.x + r.width * ${at[0]}), y = Math.round(r.y + r.height * ${at[1]});
    const top = document.elementFromPoint(x, y); return { x, y, hit: e.contains(top), top: top?.className?.toString().slice(0, 80) } })()`)
  if (!point) throw new Error(`Missing ${selector} #${index}`)
  if (!point.hit) throw new Error(`Covered ${selector} #${index} by ${point.top}`)
  win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y })
  for (let n = 1; n <= count; n += 1) {
    win.webContents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: n })
    win.webContents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: n })
  }
  await settle()
}
async function key(keyCode, modifiers = []) {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
  await settle()
}
async function type(text) {
  for (const character of text) {
    win.webContents.sendInputEvent({ type: 'char', keyCode: character })
    await sleep(8)
  }
  await settle(100)
}
const entry = '.sidebar-footer--applications > button:first-child'
const composer = '.composer__input textarea'
const geometry = () => js(`(() => {
  const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) };
  const wrap = document.querySelector('.composer-wrap'), shell = wrap?.parentElement;
  return { viewport: box(shell), scroll: shell && [shell.scrollWidth - shell.clientWidth, shell.scrollHeight - shell.clientHeight],
    composer: wrap && getComputedStyle(wrap).display !== 'none' ? box(wrap) : null, toolbar: box(document.querySelector('.composer__toolbar')), textarea: box(document.querySelector('.composer__input textarea')),
    send: box(document.querySelector('.composer-wrap .composer__submit-actions .send-button')), focus: document.activeElement?.className || document.activeElement?.tagName,
    cells: [...document.querySelectorAll('.conversation-view-cell')].map(c => ({ box: box(c), title: c.querySelector('strong')?.textContent ?? null, active: c.dataset.active, focused: c.dataset.focused, messages: c.querySelectorAll('article.message').length, body: box(c.querySelector('.conversation-view-cell__body')) })) } })()`)
function composerInside(name, state) {
  const cell = state.cells.find(item => item.active === 'true')
  if (!cell || !state.composer) { check(name, false, { active: cell?.title, composer: state.composer }); return }
  const [cx, cy, cw, ch] = cell.box, [x, y, w, h] = state.composer
  const [sx, sy, sw, sh] = state.send ?? [0, 0, 0, 0]
  check(name, x >= cx && y >= cy && x + w <= cx + cw + 1 && y + h <= cy + ch + 1 && sx >= cx && sy >= cy && sx + sw <= cx + cw && sy + sh <= cy + ch,
    { cell: cell.box, composer: state.composer, textarea: state.textarea, send: state.send })
  const [, ty, , th] = state.textarea
  check(name + ': one line, text beside the send button', h <= 60 && th === 32 && ty >= y && Math.abs(ty - sy) <= 1, { composer: state.composer, textarea: state.textarea, send: state.send })
}
const focusIs = selector => js(`!!document.activeElement?.matches(${JSON.stringify(selector)})`)
const blank = () => js(`[...document.querySelectorAll('.conversation-view-cell')].map(c => { const last = [...c.querySelectorAll('.message__body')].at(-1)?.querySelector('ul'); const body = c.querySelector('.conversation-view-cell__body'); return last && body ? Math.round(body.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) : null })`)

async function dismissDialogs(wait) {
  if (wait) await waitFor("!!document.querySelector('section.release-notes-dialog')", 6_000).catch(() => {})
  if (await js("!!document.querySelector('section.release-notes-dialog')")) await click('.release-notes-dialog__header button.icon-button')
}
const conversations = Array.from({ length: 14 }, (_, n) => ({ id: randomUUID(), title: `Session ${String(n + 1).padStart(2, '0')}` }))
const richAnswer = 'Session 02 rich answer with a [link](https://example.invalid/) and a [relative link](docs/none.md).\n\n```mermaid\ngraph TD; A[Start] --> B[End]\n```\n\n```html\n<!doctype html><html><body><h1>Preview</h1><button>Press</button></body></html>\n```\n'
async function seed() {
  // Its failure notice would cover the cells at the right.
  await js('window.goodbuddy.updates.updateSettings({ checkUpdatesOnStartup: false }).then(() => true)')
  const projectId = await js("window.goodbuddy.projects.list(false).then(l => l.find(p => p.kind === 'user' && p.executionSpace.kind === 'local')?.id)")
  const now = Date.now()
  await js("window.goodbuddy.knowledge.createLibrary({ name: 'Check library', description: '', storageMode: 'managed', graphEnabled: false, graphStrategy: 'rules' }).then(() => true)").catch(error => record('library', error.message))
  await js(`window.goodbuddy.conversations.saveLocal(${JSON.stringify(conversations.map(({ id, title }, n) => ({
    header: { id, projectId, title, updatedAt: now - n * 60_000, knowledgeLibraryIds: [], knowledgeRetrievalMode: 'auto' },
    messages: Array.from({ length: 12 }, (_, m) => ({ id: randomUUID(), role: m % 2 ? 'assistant' : 'user', state: 'complete', createdAt: now - n * 60_000 - (12 - m) * 1000,
      content: n === 1 && m === 11 ? richAnswer : m % 2 ? `## ${title} answer ${m}\n\nText with **bold** and \`code\`.\n\n- one\n- two` : `${title} question ${m}` }))
  })))}).then(() => true)`)
}
async function reload() {
  win.webContents.reload()
  await sleep(500)
  await waitFor(`!!document.querySelector(${JSON.stringify(composer)}) && document.querySelectorAll('button.conversation-item').length >= 8`, 60_000)
  await dismissDialogs(false)
  await sleep(1_000)
}
const row = title => js(`(() => { const all = [...document.querySelectorAll('button.conversation-item')]; return all.findIndex(b => b.textContent.includes(${JSON.stringify(title)})) })()`)
async function openFromList(title) { await click('button.conversation-item', { index: await row(title), at: [0.3, 0.5] }); await settle(400) }
async function fillEmptyCells() {
  const placed = []
  for (let guard = 0; guard < 9; guard += 1) {
    if (!await js("!!document.querySelector('.conversation-view-cell__add')")) break
    await click('.conversation-view-cell__add')
    await waitFor("!!document.querySelector('.conversation-view-picker')")
    const index = await js(`[...document.querySelectorAll('.conversation-view-picker__row')].findIndex((r, i) => i > 0 && /^Session/.test(r.querySelector('span:not(.conversation-view-status)').textContent) && !/已在面板中|In the panel/.test(r.textContent))`)
    await click('.conversation-view-picker__row', { index })
    await settle(400)
    placed.push(index)
  }
  return placed.length
}

// The message column of every shown cell: even gaps on both sides, nothing cut off.
async function columnsFit(name) {
  const cells = await js(`[...document.querySelectorAll('.conversation-view-cell')].filter(c => getComputedStyle(c).visibility !== 'hidden' && c.querySelector('.message-list')).map(c => {
    const chat = c.querySelector('.chat'), r = chat.getBoundingClientRect(), l = c.querySelector('.message-list').getBoundingClientRect();
    return { title: c.querySelector('strong')?.textContent, cell: Math.round(c.getBoundingClientRect().width), narrow: c.dataset.narrow ?? null, column: Math.round(l.width), left: Math.round(l.left - r.left), right: Math.round(r.left + chat.clientWidth - l.right), overflow: chat.scrollWidth - chat.clientWidth } })`)
  check('columns fit: ' + name, cells.length > 0 && cells.every(c => c.left >= 8 && Math.abs(c.left - c.right) <= 2 && c.overflow <= 0 && c.column <= 820), cells)
}

// Hovers the role chip and measures the room between its rounded end and the composer's rounded corner.
async function chipClear(name) {
  const at = await js("(() => { const r = document.querySelector('.composer-picker--chip > .model-button').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] })()")
  win.webContents.sendInputEvent({ type: 'mouseMove', x: at[0], y: at[1] })
  await settle(300)
  const found = await js(`(() => {
    const chip = document.querySelector('.composer-picker--chip > .model-button'), box = chip.closest('.composer'), c = chip.getBoundingClientRect(), b = box.getBoundingClientRect();
    const outer = parseFloat(getComputedStyle(box).borderTopLeftRadius), inner = c.height / 2, x = c.x - b.x, y = c.y - b.y;
    const dx = Math.max(0, outer - x - inner), dy = Math.max(0, outer - y - inner);
    const input = box.querySelector('.composer__input');
    return { hovered: chip.matches(':hover'), left: x, top: y, radius: outer, gap: Math.round((dx && dy ? outer - inner - Math.hypot(dx, dy) : Math.min(x, y)) * 10) / 10, composer: Math.round(b.height), inputScrolls: input.scrollHeight - input.clientHeight } })()`)
  check('role chip clear of the corner: ' + name, found.hovered && found.gap >= 3 && found.left >= 3 && found.top >= 3, found)
  check('one line of input fits: ' + name, found.inputScrolls <= 0, found.inputScrolls)
}

async function layoutChecks() {
  await openFromList('Session 01')
  const normal = await geometry()
  record('normal composer', { composer: normal.composer, textarea: normal.textarea })
  record('role chip: normal', await js("(() => { const e = document.querySelector('.composer-picker--chip > .model-button'), s = getComputedStyle(e); return { background: s.backgroundColor, shadow: s.boxShadow, disabled: e.disabled } })()"))
  await chipClear('normal')
  await shot('01-normal')

  await click(entry)
  await waitFor("!!document.querySelector('.conversation-view-canvas')")
  let state = await geometry()
  record('opened', state)
  check('opening focuses the composer', await focusIs(composer), state.focus)
  check('current conversation is placed', state.cells.some(c => c.title === 'Session 01' && c.active === 'true'))
  check('sidebar hidden', await js("document.querySelector('#primary-sidebar').getBoundingClientRect().width < 5 || document.querySelector('#primary-sidebar').getAttribute('aria-hidden') === 'true' || document.querySelector('#primary-sidebar').inert"))
  composerInside('composer inside active cell 2x2', state)
  await shot('02-opened')

  await click('.conversation-view-cell__add')
  await shot('03-picker')
  check('picker close button is at the right', await js("(() => { const h = document.querySelector('.conversation-view-picker__header').getBoundingClientRect(), b = document.querySelector('.conversation-view-picker__header .icon-button').getBoundingClientRect(); return h.right - b.right < 20 })()"))
  await key('Escape')
  check('picker returns focus', await js("document.activeElement?.className === 'conversation-view-cell__add'"), await js('document.activeElement?.className'))
  await fillEmptyCells()
  state = await geometry()
  check('2x2 filled', state.cells.every(c => c.title && c.messages > 0), state.cells.map(c => [c.title, c.messages]))
  composerInside('composer inside last cell', state)
  await columnsFit('2x2')
  await shot('04-filled-2x2')

  await click('.conversation-view-cell__body', { index: 0, at: [0.5, 0.3] })
  await click(composer)
  await type('line one of a draft')
  state = await geometry()
  check('click activates first cell', state.cells[0].active === 'true')
  composerInside('composer inside first cell', state)
  await key('Right', ['alt'])
  state = await geometry()
  check('Alt+Right moves on', state.cells[1].active === 'true' && state.focus === 'TEXTAREA', { active: state.cells.map(c => c.active), focus: state.focus })
  check('draft stays with its cell', await js("document.querySelector('.conversation-view-preview__input[data-draft=true]')?.textContent") === 'line one of a draft')
  await shot('05-draft-preview')

  await click('.conversation-view-cell__maximize', { index: 2 })
  state = await geometry()
  check('maximize activates its cell', state.cells[2].active === 'true' && state.cells[2].box[2] === state.viewport[2], state.cells[2])
  composerInside('composer inside maximized cell', state)
  await columnsFit('maximized')
  await shot('06-maximized')
  await key('Escape')
  state = await geometry()
  check('Escape restores', state.cells[2].box[2] < state.viewport[2], state.cells[2].box)

  // Full panel: the user decides.
  await key('B', ['control'])
  await shot('07-list-open')
  const free = await js(`(() => { const placed = [...document.querySelectorAll('.conversation-view-cell strong')].map(e => e.textContent); return ${JSON.stringify(conversations.map(c => c.title))}.find(t => !placed.includes(t)) })()`)
  await openFromList(free)
  check('full panel asks', await js("!!document.querySelector('.conversation-view-pending')"), free)
  await shot('08-full')
  await click('.conversation-view-pending .primary-button')
  state = await geometry()
  check('replace shows it', state.cells.some(c => c.title === free && c.active === 'true'), state.cells.map(c => [c.title, c.active]))
  await key('B', ['control'])

  const divider = await js("(() => { const r = document.querySelector('.conversation-view-divider--horizontal').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height * 0.3)] })()")
  const before = (await geometry()).cells[0].box[2]
  const mouse = (type, x, y) => win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] })
  mouse('mouseDown', ...divider)
  for (let n = 1; n <= 10; n += 1) { mouse('mouseMove', divider[0] + n * 9, divider[1]); await sleep(16) }
  mouse('mouseUp', divider[0] + 90, divider[1])
  await settle()
  state = await geometry()
  check('divider drag widens', Math.abs(state.cells[0].box[2] - before - 90) <= 12, [before, state.cells[0].box[2]])
  composerInside('composer follows divider', state)
  await columnsFit('after dragging a divider')
  await shot('09-divider')

  const nine = '.conversation-view-toolbar__presets button:nth-child(3)'
  record('3x3 at 1280x800', await js(`({ disabled: document.querySelector('${nine}').disabled, title: document.querySelector('${nine}').title })`))
  if (!await js(`document.querySelector('${nine}').disabled`)) {
    await click(nine)
    await fillEmptyCells()
    state = await geometry()
    check('3x3 filled', state.cells.length === 9 && state.cells.every(c => c.title && c.messages > 0), state.cells.map(c => [c.title, c.box, c.messages]))
    composerInside('composer inside 3x3 cell', state)
    check('3x3 needs no scrolling', state.scroll[0] <= 0 && state.scroll[1] <= 0, state.scroll)
    record('blank below the last text', await blank())
    await columnsFit('3x3')
    await shot('10-3x3')
    win.setContentSize(1000, 640)
    await settle(500)
    await columnsFit('3x3 at 1000x640')
    record('3x3 at 1000x640', await geometry())
    await shot('11-3x3-small')
    win.setContentSize(1280, 800)
    await settle(500)
  }

  await key('G', ['control'])
  check('Ctrl+G closes', !await js("!!document.querySelector('.conversation-view-canvas')"))
  await settle(400)
  check('closing returns focus to the entry button', await focusIs(entry), await js('document.activeElement?.outerHTML.slice(0, 120)'))
  await click(composer)
  await key('G', ['control'])
  await key('G', ['control'])
  check('Ctrl+G twice keeps the composer focus', await focusIs(composer), await js('document.activeElement?.outerHTML.slice(0, 120)'))
  const after = await geometry()
  record('normal composer after', { composer: after.composer, textarea: after.textarea, focus: after.focus })
  check('composer height is back', Math.abs(after.textarea[3] - normal.textarea[3]) <= 1, [normal.textarea, after.textarea])
  await shot('12-back')

  await js("window.goodbuddy.updates.updateSettings({ transparentFrostedEffectEnabled: true }).then(() => true)")
  await js("localStorage.setItem('goodbuddy.interface-layout', 'workbench'); localStorage.setItem('goodbuddy.appearance-theme', 'dark')")
  await reload()
  record('workbench', await js("({ layout: document.documentElement.dataset.layout, theme: document.documentElement.dataset.theme, glass: document.documentElement.dataset.frostedGlass })"))
  await shot('13-workbench-normal')
  await key('G', ['control'])
  await waitFor("!!document.querySelector('.conversation-view-canvas')")
  await click('.conversation-view-toolbar__presets button:nth-child(2)')
  state = await geometry()
  const topbar = await js("document.querySelector('.topbar').getBoundingClientRect().bottom")
  check('glass keeps cells below the top bar', state.cells.every(c => c.box[1] >= topbar - 1), { topbar, cells: state.cells.map(c => c.box) })
  await fillEmptyCells()
  composerInside('composer inside workbench cell', await geometry())
  await columnsFit('workbench 2x2')
  await shot('14-workbench-panel')

  record('layout before', await js("localStorage.getItem('goodbuddy.interface-layout')"))
  await js("localStorage.setItem('goodbuddy.interface-layout', 'classic'); localStorage.setItem('goodbuddy.appearance-theme', 'light')")
  await reload()
  record('classic', await js("({ layout: document.documentElement.dataset.layout, theme: document.documentElement.dataset.theme })"))
  record('classic footer', await js("[...document.querySelectorAll('.sidebar-footer--applications > button')].map(b => ({ width: Math.round(b.getBoundingClientRect().width), clipped: [...b.querySelectorAll('span')].some(s => s.scrollWidth > s.clientWidth + 1), text: b.textContent }))"))
  await shot('15-classic-normal')
  await click(entry)
  await waitFor("!!document.querySelector('.conversation-view-canvas')")
  state = await geometry()
  check('classic: opening focuses the composer', await focusIs(composer), state.focus)
  composerInside('composer inside classic cell', state)
  await shot('16-classic-panel')
  await key('B', ['control'])
  await shot('17-classic-list')
}

const TASKS = '10000000-0000-4000-8000-000000000001', FILES = '10000000-0000-4000-8000-000000000002'
const activeTab = id => '.conversation-view-cell[data-active="true"] [data-workbar-tab="' + id + '"]'
const activeCell = '.conversation-view-cell[data-active="true"]'
const bar = () => js(`(() => {
  const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) };
  const aside = document.querySelector('#assistant-sidebar'), cell = document.querySelector('.conversation-view-cell[data-active="true"]');
  const r = aside.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { aside: box(aside), inCell: aside.hasAttribute('data-in-cell'), open: aside.classList.contains('assistant-sidebar--open'), visibility: getComputedStyle(aside).visibility, front: aside.contains(hit),
    title: cell?.querySelector('strong')?.textContent, body: box(cell?.querySelector('.conversation-view-cell__body')), composer: box(document.querySelector('.composer-wrap')),
    selected: cell?.querySelector('[role=tab][aria-selected=true]')?.dataset.workbarTab ?? null, panel: [...aside.querySelectorAll('[role=tabpanel]')].filter(p => !p.hidden).map(p => p.id),
    placeholders: [...document.querySelectorAll('.conversation-view-cell__placeholder')].map(p => p.closest('.conversation-view-cell').querySelector('strong').textContent),
    viewport: box(document.querySelector('.conversation-view-canvas')?.parentElement), focus: document.activeElement?.outerHTML.slice(0, 100) } })()`)
function barInCell(name, s) {
  const [ax, ay, aw, ah] = s.aside, [bx, by, bw, bh] = s.body
  check(name, s.inCell && s.open && s.visibility === 'visible' && s.front && ax >= bx && ay >= by - 1 && ax + aw <= bx + bw && ay + ah <= by + bh + 1 && aw > bw - 16 && ah > bh - 20, s)
}
const nativeViews = () => win.contentView.children.filter(v => v.webContents && v.webContents !== win.webContents).map(v => ({ bounds: v.getBounds(), visible: v.getVisible?.() }))
const host = () => js("(() => { const h = [...document.querySelectorAll('.assistant-sidebar__browser-viewport')].find(e => e.getBoundingClientRect().width > 0); if (!h) return null; const r = h.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } })()")
const nativeMatches = async () => { const h = await host(); return { h, views: nativeViews(), ok: Boolean(h) && nativeViews().some(v => v.visible !== false && Math.abs(v.bounds.x - h.x) <= 1 && Math.abs(v.bounds.y - h.y) <= 1 && Math.abs(v.bounds.width - h.width) <= 1 && Math.abs(v.bounds.height - h.height) <= 1) } }
const nativeShown = async () => { const h = await host(); return h && nativeViews().some(v => v.visible !== false && v.bounds.width > 1 && v.bounds.x === h.x) }
async function soft(name, run) { try { await run() } catch (error) { check(name, false, String(error.message)); await shot('fail-' + name.replace(/\W+/g, '-')).catch(() => {}) } }

async function workbarRound(tag) {
  await openFromList('Session 01')
  const side = await js("(() => { const r = document.querySelector('#assistant-sidebar').getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })()")
  record(tag + ' side before', side)
  await key('G', ['control'])
  await waitFor("!!document.querySelector('.conversation-view-canvas')")
  await click('.conversation-view-toolbar__presets button:nth-child(2)')
  await fillEmptyCells()
  await click('.conversation-view-cell__body', { index: 0, at: [0.5, 0.3] })
  let s = await bar()
  check(tag + ' starts with conversations in front', !s.open && s.visibility === 'hidden', s)
  const viewportBefore = s.viewport
  await shot(tag + '-1-panel')
  await soft(tag + ' open files', async () => {
    await click(activeTab(FILES))
    s = await bar()
    barInCell(tag + ' files tab fills the active cell', s)
    check(tag + ' files tab is selected', s.selected === FILES, s.selected)
    check(tag + ' panel area keeps its width', s.viewport[2] === viewportBefore[2], [viewportBefore, s.viewport])
    await shot(tag + '-2-files')
  })
  await soft(tag + ' other cell', async () => {
    await click('.conversation-view-cell[data-active="false"] .conversation-view-tabs__slot .conversation-view-tab', { index: 0 })
    s = await bar()
    barInCell(tag + ' tab of another cell brings the workbar over', s)
    check(tag + ' tasks tab selected and focused there', s.selected === TASKS && s.focus.includes(TASKS), [s.selected, s.focus])
    check(tag + ' first cell shows a placeholder', s.placeholders.length === 1, s.placeholders)
    const widths = await js("[...document.querySelectorAll('.conversation-view-cell')].map(c => [c.clientWidth, ...[...c.children].map(e => e.offsetWidth + (e.matches('.conversation-view-cell__add') ? 16 : 0))])")
    check(tag + ' every row fills its cell', widths.every(([cell, ...rows]) => rows.every(row => Math.abs(row - cell) <= 1)), widths)
    await shot(tag + '-3-second-cell')
    await key('Left', ['alt'])
    s = await bar()
    check(tag + ' first cell comes back to files', s.selected === FILES && s.open, s)
    barInCell(tag + ' workbar is back in the first cell', s)
    await click('.conversation-view-cell__placeholder')
    s = await bar()
    check(tag + ' placeholder click restores tasks', s.selected === TASKS && s.open, s)
    barInCell(tag + ' placeholder brings the workbar', s)
  })
  await soft(tag + ' conversation tab', async () => {
    await click(activeCell + ' .conversation-view-tabs > button')
    s = await bar()
    check(tag + ' conversation tab closes the workbar here', !s.open && s.selected === null && s.placeholders.length === 1, s)
  })
  await soft(tag + ' catalog', async () => {
    await click(activeCell + ' .workbar-shell__add')
    s = await bar()
    barInCell(tag + ' + opens the catalog in the cell', s)
    await shot(tag + '-4-catalog')
    await key('Escape')
    s = await bar()
    check(tag + ' Escape returns to the conversation', !s.open, s)
  })
  await soft(tag + ' composer menu', async () => {
    await click(activeTab(FILES))
    await click('.composer-wrap .composer__more')
    const menu = await js("(() => { const m = document.querySelector('.composer__controls'); if (!m) return null; const r = m.getBoundingClientRect(); const h = document.elementFromPoint(r.x + r.width / 2, r.y + Math.min(20, r.height / 2)); return { box: [r.x, r.y, r.width, r.height].map(Math.round), front: m.contains(h), top: h?.className?.toString().slice(0, 80) } })()")
    check(tag + ' composer menu is above the workbar', Boolean(menu?.front), menu)
    await shot(tag + '-5-composer-menu')
    await key('Escape')
  })
  await soft(tag + ' browser', async () => {
    await click(activeCell + ' .workbar-shell__add')
    const index = await js("[...document.querySelectorAll('#assistant-sidebar .workbar-shell__catalog-copy strong')].findIndex(e => /浏览器|Browser/.test(e.textContent))")
    await click('#assistant-sidebar .workbar-shell__catalog-copy strong', { index })
    await sleep(2500)
    s = await bar()
    barInCell(tag + ' new browser tab stays open in the cell', s)
    const address = "#assistant-sidebar input[aria-label='浏览器地址'], #assistant-sidebar input[aria-label='Browser address']"
    await click(address)
    await type('http://127.0.0.1:' + (process.env.GB_CHECK_PORT || 11987) + '/')
    await key('Return')
    await sleep(2500)
    await shot(tag + '-5-browser')
    let native = await nativeMatches()
    check(tag + ' native page sits on its place', native.ok, native)
    await click(activeCell + ' .conversation-view-cell__header > button[aria-haspopup="menu"]')
    await sleep(200)
    check(tag + ' cell menu is not covered by the page', !await nativeShown(), nativeViews())
    await shot(tag + '-6-browser-menu')
    await key('Escape')
    await sleep(200)
    native = await nativeMatches()
    check(tag + ' page returns after the menu', native.ok, native)
    const full = await js("[...document.querySelectorAll('#assistant-sidebar button')].findIndex(b => /全屏|full ?screen|最大化/i.test(b.getAttribute('aria-label') ?? ''))")
    await click('#assistant-sidebar button', { index: full })
    await sleep(400)
    s = await bar()
    native = await nativeMatches()
    check(tag + ' browser full screen leaves the cell', !s.inCell && s.aside[2] > s.body[2] + 100 && native.ok, { s, native })
    await shot(tag + '-6-fullscreen')
    await key('Escape')
    await sleep(400)
    s = await bar()
    barInCell(tag + ' full screen returns into the cell', s)
    await click(activeCell + ' .conversation-view-cell__maximize')
    await sleep(400)
    s = await bar()
    check(tag + ' maximized shows the workbar beside', s.open && !s.inCell && s.aside[2] > 100 && s.aside[0] >= s.viewport[0] + s.viewport[2] - 2, s)
    native = await nativeMatches()
    check(tag + ' native page follows to the side', native.ok, native)
    await shot(tag + '-7-maximized')
    await click(composer)
    await key('Escape')
    await sleep(400)
    s = await bar()
    barInCell(tag + ' workbar returns into the cell', s)
    native = await nativeMatches()
    check(tag + ' native page returns into the cell', native.ok, native)
    await click('.conversation-view-cell[data-active="false"] .conversation-view-preview__input')
    await sleep(300)
    check(tag + ' page is hidden with its cell inactive', !await nativeShown(), nativeViews())
    await key('G', ['control'])
    await key('G', ['control'])
  })
  await soft(tag + ' terminal', async () => {
    await click('.conversation-view-cell__body', { index: 2, at: [0.5, 0.3] })
    await click(activeCell + ' .workbar-shell__add')
    const index = await js("[...document.querySelectorAll('#assistant-sidebar .workbar-shell__catalog-copy strong')].findIndex(e => /终端|Terminal/.test(e.textContent))")
    await click('#assistant-sidebar .workbar-shell__catalog-copy strong', { index })
    await sleep(2500)
    s = await bar()
    barInCell(tag + ' terminal opens in the cell', s)
    await js("window.__terminal = document.querySelector('#assistant-sidebar .xterm'); true")
    await shot(tag + '-7-terminal')
    await key('Right', ['alt'])
    await key('Left', ['alt'])
    s = await bar()
    check(tag + ' terminal survives moving between cells', await js("Boolean(window.__terminal) && window.__terminal.isConnected && window.__terminal.getBoundingClientRect().width > 100"), s)
    const tabAt = await js(`(() => { const r = document.querySelector('${activeCell} .workbar-shell__tab-item--active').getBoundingClientRect(); return [Math.round(r.x + 8), Math.round(r.y + r.height / 2)] })()`)
    win.webContents.sendInputEvent({ type: 'mouseMove', x: tabAt[0], y: tabAt[1] })
    await settle(400)
    await click(activeCell + ' .workbar-shell__tab-item--active .workbar-shell__tab-close')
    await sleep(500)
    await shot(tag + '-7-terminal-close')
    record(tag + ' terminal close', await js("(() => { const d = [...document.querySelectorAll('[role=alertdialog], [role=dialog]')].find(e => e.getBoundingClientRect().width > 0); if (!d) return null; const r = d.getBoundingClientRect(); return { box: [r.x, r.y, r.width, r.height].map(Math.round), buttons: [...d.querySelectorAll('button')].map(b => b.textContent), front: d.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) } })()"))
    await key('Escape')
  })
  await soft(tag + ' narrow header', async () => {
    const nine = '.conversation-view-toolbar__presets button:nth-child(3)'
    if (await js("document.querySelector('" + nine + "').disabled")) { record(tag + ' 3x3 unavailable', null); return }
    await click(nine)
    await fillEmptyCells()
    await click(activeTab(FILES))
    s = await bar()
    barInCell(tag + ' 3x3 files in cell', s)
    record(tag + ' 3x3 headers', await js("[...document.querySelectorAll('.conversation-view-cell__header')].map(h => ({ w: Math.round(h.clientWidth), title: Math.round(h.querySelector('strong')?.getBoundingClientRect().width ?? 0), slot: (s => s && [s.clientWidth, s.scrollWidth])(h.querySelector('.conversation-view-tabs__slot')) }))"))
    await shot(tag + '-8-3x3')
  })
  await key('G', ['control'])
  await settle(500)
  const back = await js("(() => { const a = document.querySelector('#assistant-sidebar'), r = a.getBoundingClientRect(); return { box: [r.x, r.y, r.width, r.height].map(Math.round), inCell: a.hasAttribute('data-in-cell'), tabs: a.querySelectorAll('[role=tab]').length } })()")
  check(tag + ' closing the panel restores the side workbar', !back.inCell && Math.abs(back.box[2] - side[2]) <= 1 && back.tabs > 0, { side, back })
  await shot(tag + '-9-closed')
}
async function workbarChecks() {
  await js("localStorage.setItem('goodbuddy.interface-layout', 'workbench')")
  await reload()
  await workbarRound('workbench')
  await js("localStorage.setItem('goodbuddy.interface-layout', 'classic')")
  await reload()
  await workbarRound('classic')
}

const tools = { win: () => win, js, check, record, click, key, type, shot, settle, waitFor, row, soft, composer, artifacts, errors, reload, openFromList, fillEmptyCells }
const windows = createWindowChecks(tools), composerChecks = createComposerChecks(tools)

void app.whenReady().then(async () => {
  try {
    for (let i = 0; i < 300 && !win; i += 1) await sleep(100)
    win.setContentSize(1280, 800)
    await waitFor(`!!document.querySelector(${JSON.stringify(composer)}) && !!document.querySelector('button.new-chat')`, 60_000)
    await dismissDialogs(true)
    await seed()
    await reload()
    if (mode === 'layout') await layoutChecks()
    else if (mode === 'composer') await composerChecks()
    else if (mode === 'workbar') await workbarChecks()
    else if (mode === 'window') await windows.windowMode()
    else if (mode === 'stream') await windows.streamMode()
    else throw new Error(`Unknown mode ${mode}`)
  } catch (error) {
    failed += 1
    record('FAIL driver', error.stack)
    await shot('failure').catch(() => {})
  }
  record('renderer errors', Object.entries(errors.reduce((all, e) => ({ ...all, [e]: (all[e] ?? 0) + 1 }), {})))
  writeFileSync(join(artifacts, 'result.json'), JSON.stringify(results, null, 2))
  console.log(failed ? `${failed} checks failed` : 'All checks passed')
  const code = failed ? 1 : 0
  if (mode === 'window') {
    // A conversation window is still open; quitting must not hang on it.
    setTimeout(() => { console.log('FAIL quit hangs'); app.exit(3) }, 20_000)
    // The app ends its own cleanup with app.exit(0), which skips will-quit.
    const exit = app.exit.bind(app)
    app.exit = appCode => exit(appCode || code)
    app.quit()
  } else app.exit(code)
})
