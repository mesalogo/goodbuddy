// The one-line input of the view panel, driven with native input. Loaded by view-panel-driver.mjs.
import { setTimeout as sleep } from 'node:timers/promises'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const more = '.composer-wrap .composer__more', controls = '.composer-wrap .composer__controls'
const nestedMenus = [
  ['attachments', '[popovertarget="composer-attachment-picker"]', '#composer-attachment-picker', 0],
  ['sources', `${controls} .composer__options-trigger`, '#composer-options', 0],
  ['runtime options', `${controls} .composer__options-trigger`, '#composer-runtime-options', 1],
  ['model', `${controls} .composer__configuration > .runtime-picker > .model-button`, '.runtime-picker__menu--columns', 0],
  ['role', `${controls} > .composer-picker > .model-button`, '.composer-picker__menu', 0]
]

export function createComposerChecks(t) {
  const { js, check, click, key, type, shot, settle, waitFor, soft, composer } = t
  const shown = selector => js(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(e => e.getBoundingClientRect().width > 0)`)
  const menuOpen = () => js(`!!document.querySelector('${controls}:popover-open')`)
  const activeIndex = () => js("[...document.querySelectorAll('.conversation-view-cell')].findIndex(c => c.dataset.active === 'true')")
  // The parts of the input of one cell, real or preview, and the messages above it.
  const line = index => js(`(() => { const cell = document.querySelectorAll('.conversation-view-cell')[${index}], active = cell.dataset.active === 'true';
    const root = active ? document.querySelector('.composer-wrap') : cell.querySelector('.conversation-view-preview');
    const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10) };
    const chat = cell.querySelector('.chat'), last = [...cell.querySelectorAll('.message__body')].at(-1);
    return { frame: box(root.querySelector('.composer')), more: box(root.querySelector('.composer__more')), text: box(root.querySelector('.composer__input textarea, .conversation-view-preview__input')),
      send: box([...root.querySelectorAll('.send-button')].at(-1)), body: box(cell.querySelector('.conversation-view-cell__body')), scrollTop: Math.round(chat.scrollTop), last: box(last) } })()`)
  const same = (a, b) => Boolean(a && b) && a.every((value, n) => Math.abs(value - b[n]) <= 1)
  const visible = (selector, index = 0) => js(`(() => { const m = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.getBoundingClientRect().width > 0)[${index}]; if (!m) return null;
    const r = m.getBoundingClientRect(), at = (x, y) => { const h = document.elementFromPoint(x, y); return m.contains(h) || (h?.className?.toString().slice(0, 60) ?? 'nothing') };
    return { box: [r.x, r.y, r.width, r.height].map(Math.round), window: [innerWidth, innerHeight], front: [at(r.x + r.width / 2, r.y + 6), at(r.x + r.width / 2, r.bottom - 6)] } })()`)
  const inside = found => Boolean(found) && found.box[0] >= 0 && found.box[1] >= 0 && found.box[0] + found.box[2] <= found.window[0] && found.box[1] + found.box[3] <= found.window[1] && found.box[3] >= 30 && found.front.every(v => v === true)
  const slug = text => text.replace(/\W+/g, '-')
  const paste = () => js(`(() => { const data = new DataTransfer(); const bytes = Uint8Array.from(atob('${png}'), c => c.charCodeAt(0)); data.items.add(new File([bytes], 'p.png', { type: 'image/png' }));
    document.querySelector(${JSON.stringify(composer)}).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); return true })()`)
  const withinCell = async name => {
    const found = await js(`(() => { const cell = document.querySelector('.conversation-view-cell[data-active="true"]').getBoundingClientRect(), box = document.querySelector('.composer-wrap .composer').getBoundingClientRect(), text = document.querySelector(${JSON.stringify(composer)}).getBoundingClientRect(), send = document.querySelector('.composer-wrap .composer__submit-actions .send-button').getBoundingClientRect(), body = document.querySelector('.conversation-view-cell[data-active="true"] .conversation-view-cell__body').getBoundingClientRect();
      return { cell: [cell.top, cell.bottom].map(Math.round), box: [box.top, box.bottom].map(Math.round), text: [text.top, text.bottom].map(Math.round), send: [send.top, send.bottom].map(Math.round), body: [body.top, body.bottom].map(Math.round) } })()`)
    check(name, found.box[0] >= found.cell[0] + 28 && found.box[1] <= found.cell[1] && found.text[1] <= found.box[1] && found.send[1] <= found.box[1] && found.text[1] - found.text[0] >= 32 && found.body[1] <= found.box[0] + 1, found)
    return found
  }

  // The first cell can inherit an open sidebar from single-chat mode on entry.
  async function showConversations() {
    const tab = '.conversation-view-cell:has(.conversation-view-cell__body[inert]) .conversation-view-tab:first-child'
    if (await shown(tab)) await click(tab)
  }

  async function aligned(tag, scaled = false) {
    const count = await js("document.querySelectorAll('.conversation-view-cell').length")
    for (const index of [...new Set([0, Math.floor(count / 2), count - 1])]) {
      // Electron's native coordinates and DOM pixels differ under webContents zoom.
      if (scaled) await js(`document.querySelectorAll('.conversation-view-cell__title')[${(index + 1) % count}].click()`)
      else await click('.conversation-view-cell__title', { index: (index + 1) % count })
      await settle(150)
      await js(`(() => {
        const cell = document.querySelectorAll('.conversation-view-cell')[${index}];
        const nodes = [cell, ...['.conversation-view-cell__header', '.conversation-view-cell__title', '.conversation-view-cell__body', '.chat'].map(s => cell.querySelector(s)), [...cell.querySelectorAll('.message__body')].at(-1)];
        const snapshot = () => nodes.map(e => { const r = e.getBoundingClientRect(); return [r.y, r.height] });
        const frames = new Set();
        let id;
        const sample = () => { frames.add(JSON.stringify(snapshot())); id = requestAnimationFrame(sample) };
        sample();
        window.finishCellCheck = () => { cancelAnimationFrame(id); delete window.finishCellCheck; return [...frames].map(v => JSON.parse(v)) };
      })()`)
      const before = await line(index)
      if (scaled) {
        await js(`document.querySelectorAll('.conversation-view-cell')[${index}].querySelector('.conversation-view-preview__input').click()`)
        await settle(250)
      } else await click(`.conversation-view-cell:nth-of-type(${index + 1}) .conversation-view-preview__input`).catch(async () => {
        await click('.conversation-view-preview__input', { index: await js(`[...document.querySelectorAll('.conversation-view-preview__input')].findIndex(e => e.closest('.conversation-view-cell') === document.querySelectorAll('.conversation-view-cell')[${index}])`) })
      })
      const after = await line(index)
      check(`${tag}: cell ${index + 1} input stays aligned`, Math.abs(before.frame[1] - after.frame[1]) <= 0.1, [before.frame, after.frame])
      const frames = await js('window.finishCellCheck()')
      check(`${tag}: cell ${index + 1} stays vertically stable through activation`, frames.length === 1, frames)
      check(`${tag}: cell ${index + 1} keeps every part in place when activated`, await activeIndex() === index && ['frame', 'more', 'text', 'send', 'body', 'last'].every(part => same(before[part], after[part])) && before.scrollTop === after.scrollTop, { before, after })
    }
  }

  async function menus(tag, index) {
    const name = `${tag}, cell ${index + 1}`
    await soft(`${name}: menu`, async () => {
      const count = await js("document.querySelectorAll('.conversation-view-cell').length")
      await click('.conversation-view-cell__title', { index: (index + 1) % count })
      const preview = await js(`[...document.querySelectorAll('.conversation-view-preview .composer__more')].findIndex(e => e.closest('.conversation-view-cell') === document.querySelectorAll('.conversation-view-cell')[${index}])`)
      await click('.conversation-view-preview .composer__more', { index: preview })
      await settle(300)
      check(`${name}: "+" activates the cell and opens its menu in one step`, await activeIndex() === index && await menuOpen(), [await activeIndex(), await menuOpen()])
      const menu = await visible(controls)
      check(`${name}: menu inside the window and in front`, inside(menu), menu)
      await shot(`${slug(tag)}-${index + 1}-menu`)
      for (const [label, trigger, selector, at] of nestedMenus) {
        await soft(`${name}: ${label}`, async () => {
          if (!await menuOpen()) await click(more)
          await click(trigger, { index: at })
          await settle(200)
          const found = await visible(selector)
          check(`${name}: ${label} inside the window and in front`, inside(found), found)
          await shot(`${slug(tag)}-${index + 1}-${slug(label)}`)
          await key('Escape')
          check(`${name}: Escape closes ${label} and keeps the menu`, !await shown(selector) && await menuOpen(), { nested: await shown(selector), menu: await menuOpen() })
        })
      }
      if (!await menuOpen()) await click(more)
      await key('Escape')
      check(`${name}: Escape closes the menu and returns to "+"`, !await menuOpen() && await js(`document.activeElement === document.querySelector('${more}')`), await js('document.activeElement?.className'))
    })
  }

  return async function composerChecks() {
    await t.openFromList('Session 01')
    await key('G', ['control'])
    await waitFor("!!document.querySelector('.conversation-view-canvas')")
    await click('.conversation-view-toolbar__presets button:nth-child(2)')
    await t.fillEmptyCells()
    await showConversations()
    await aligned('2x2')
    const zoom = t.win().webContents.getZoomFactor()
    const originalSize = t.win().getContentSize()
    try {
      t.win().setContentSize(1920, 1080)
      for (const factor of [1.25, 1.5]) {
        t.win().webContents.setZoomFactor(factor)
        await settle(400)
        await aligned(`2x2 at ${factor * 100}%`, true)
      }
    } finally {
      t.win().webContents.setZoomFactor(zoom)
      t.win().setContentSize(...originalSize)
      await settle(400)
    }
    await menus('2x2', 0)
    await menus('2x2', 3)

    await soft('maximized', async () => {
      await click('.conversation-view-cell__maximize', { index: 1 })
      await click(more)
      await key('Escape')
      check('maximized: the first Escape only closes the menu', !await menuOpen() && await js("!!document.querySelector('.conversation-view-cell[data-covered=true]')"))
      await key('Escape')
      check('maximized: the next Escape restores', await js("!document.querySelector('.conversation-view-cell[data-covered=true]')"))
    })
    await soft('switching with an open menu', async () => {
      await click('.conversation-view-cell__title', { index: 0 })
      await click(more)
      await key('Right', ['alt'])
      check('Alt+Right closes the menu and moves on', !await menuOpen() && await activeIndex() === 1, [await menuOpen(), await activeIndex()])
    })
    await soft('settings from the menu', async () => {
      await click(more)
      await click(`${controls} .composer__configuration > .runtime-picker > .model-button`)
      await click('.runtime-picker__manage')
      await settle(500)
      check('settings open without the menu on top', await shown('.settings-panel') && !await menuOpen(), [await shown('.settings-panel'), await menuOpen()])
      await shot('settings')
      await key('Escape')
      await settle(300)
      if (await shown('.settings-panel')) { await t.reload(); await key('G', ['control']) }
      await waitFor("!!document.querySelector('.conversation-view-canvas')")
    })

    await click('.conversation-view-toolbar__presets button:nth-child(3)')
    await t.fillEmptyCells()
    await aligned('3x3')
    await shot('3x3')
    await menus('3x3', 0)
    await menus('3x3', 8)

    for (const [tag, width, height] of [['1280x800', 1280, 800], ['1000x640', 1000, 640]]) {
      await soft(tag + ' text', async () => {
        t.win().setContentSize(width, height)
        await settle(500)
        if (tag !== '1280x800') { await aligned(tag); await shot(slug(tag)) }
        await click('.conversation-view-cell__title', { index: 4 })
        await click(composer)
        const single = await withinCell(`${tag}: one line`)
        for (let n = 1; n <= 6; n += 1) { await type('line ' + n); if (n < 6) { t.win().webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers: ['shift'] }); t.win().webContents.sendInputEvent({ type: 'char', keyCode: 'Return', modifiers: ['shift'] }); t.win().webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers: ['shift'] }); await sleep(60) } }
        const many = await withinCell(`${tag}: six lines`)
        check(`${tag}: the input grows with its text`, many.box[1] - many.box[0] > single.box[1] - single.box[0] && Math.abs(many.box[1] - single.box[1]) <= 1, { single: single.box, many: many.box })
        await shot(`${slug(tag)}-lines`)
        await paste()
        await waitFor("!!document.querySelector('.composer-wrap .context-list .context-chip')", 8_000)
        await settle(300)
        await withinCell(`${tag}: six lines and an attachment`)
        const chip = await visible('.composer-wrap .context-list .context-chip')
        check(`${tag}: the attachment is one visible line`, Boolean(chip) && chip.box[3] <= 32 && chip.front.every(v => v === true), chip)
        await shot(`${slug(tag)}-attachment`)
        await key('A', ['control']); await key('Backspace')
        await withinCell(`${tag}: attachment alone`)
        await click('.composer-wrap .context-list .attachment-action', { index: await js("document.querySelectorAll('.composer-wrap .context-list .attachment-action').length - 1") })
        await waitFor("!document.querySelector('.composer-wrap .context-list .context-chip')", 5_000)
        const back = await withinCell(`${tag}: empty again`)
        check(`${tag}: the height is back`, back.box[0] === single.box[0], { single: single.box, back: back.box })
        for (const index of [0, 4]) {
          await click('.conversation-view-cell__title', { index })
          await click(composer)
          t.win().webContents.sendInputEvent({ type: 'keyDown', keyCode: '2', modifiers: ['shift'] })
          t.win().webContents.sendInputEvent({ type: 'char', keyCode: '@' })
          t.win().webContents.sendInputEvent({ type: 'keyUp', keyCode: '2', modifiers: ['shift'] })
          await settle(500)
          const mention = await visible('.external-reference-menu')
          check(`${tag}: @ menu of cell ${index + 1} inside the window and in front`, inside(mention), mention)
          await shot(`${slug(tag)}-mention-${index + 1}`)
          await key('Escape'); await key('Backspace')
        }
      })
    }
    await menus('1000x640', 0)
    await menus('1000x640', 8)
    t.win().setContentSize(1280, 800)

    await js("localStorage.setItem('goodbuddy.appearance-theme', 'dark')")
    await t.reload()
    await key('G', ['control'])
    await waitFor("!!document.querySelector('.conversation-view-canvas')")
    await settle(500)
    await showConversations()
    await menus('dark', 0)
    await shot('dark')
  }
}
