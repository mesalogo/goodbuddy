import { app, BrowserWindow, dialog, safeStorage } from 'electron'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { registerIpcHandlers } from '../../src/main/ipc'
import { AssistantDatabase } from '../../src/main/assistant/assistant-database'
import { ApplicationSettingsStore } from '../../src/main/application-settings-store'
import { CapabilityService } from '../../src/main/capabilities/capability-service'
import { RuntimeSettingsStore } from '../../src/main/runtime-settings-store'

const directory = process.env.GB_MCP_DIRECTORY!
app.setPath('userData', join(directory, 'profile'))
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: true, width: 1280, height: 900, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: false, preload: join(directory, 'preload.cjs') } })
  const database = new AssistantDatabase(join(directory, 'assistant.sqlite'))
  database.initialize(directory)
  const conversationId = randomUUID()
  database.saveLocalConversations([{ header: { id: conversationId, projectId: database.listProjects()[0]!.id,
    title: 'Confirmation sentinel', updatedAt: Date.now() }, messages: [
    { id: randomUUID(), role: 'assistant', state: 'complete', createdAt: Date.now(), content: 'Keep until confirmed' }
  ] }])
  const applicationSettings = new ApplicationSettingsStore(join(directory, 'application.json'))
  await applicationSettings.update({ checkUpdatesOnStartup: false })
  const cipher = { isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: (value: string) => safeStorage.encryptString(value), decrypt: (value: Buffer) => safeStorage.decryptString(value) }
  const settings = new RuntimeSettingsStore(join(directory, 'runtime.json'), cipher, {})
  const capabilities = new CapabilityService(join(directory, 'capabilities.json'),
    join(directory, 'builtin-skills'), join(directory, 'imported-skills'), cipher)
  // App, preload, IPC, settings and SQLite are production; unrelated startup services are isolated.
  const dispose = registerIpcHandlers(win,
    { capability: 'text', getStatus: async () => ({ available: true, name: 'UI regression', capability: 'text' }) } as never,
    'CommandOrControl+Shift+Space', settings, capabilities,
    { clear() {}, cancelImport() {}, getDraft: () => [] } as never,
    { snapshot: () => ({ libraries: [], sources: [], documents: [], entities: [], relations: [], evidence: [], tasks: [] }),
      database: { externalStore: { listBindings: () => [] } }, external: { listInstances: () => [] } } as never,
    database, {} as never, async () => {}, undefined, undefined,
    undefined, undefined, applicationSettings, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, { getPending: async () => undefined } as never)
  const js = <T = unknown>(code: string): Promise<T> => win.webContents.executeJavaScript(code)
  const wait = async (code: string): Promise<void> => {
    for (let i = 0; i < 400; i++) {
      if (await js(code)) return
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error(`Timeout: ${code}\n${await js('document.body.innerText')}`)
  }
  const click = async (selector: string): Promise<void> => {
    await wait(`!!document.querySelector(${JSON.stringify(selector)})`)
    await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`)
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    const point = await js<{ x: number; y: number; hit: boolean }>(`(() => {
      const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
      return {x,y,hit:e.contains(document.elementFromPoint(x,y))}; })()`)
    win.focus(); win.webContents.focus()
    win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y })
    await wait(`(() => { const e=document.querySelector(${JSON.stringify(selector)}); return e.contains(document.elementFromPoint(${point.x},${point.y})); })()`)
    win.webContents.sendInputEvent({ type: 'mouseDown', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', x: point.x, y: point.y, button: 'left', clickCount: 1 })
  }
  const escape = async (): Promise<void> => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  }
  const preserved = (): boolean => database.listConversationSummaries().some(item => item.id === conversationId)
  const assertNoMode = async (selector: string): Promise<void> => {
    assert(await js(`(() => {
      const root=document.querySelector(${JSON.stringify(selector)});
      return !!root && !root.querySelector('.composer-picker--mode, [name="workMode"], [name="defaultWorkMode"]') &&
        ![...root.querySelectorAll('button, label, [role="group"]')].some(e => /^(Ask|Execute|Plan|Default mode|Work mode)$/.test((e.getAttribute('aria-label') || e.textContent).trim()));
    })()`), `Product work mode must be absent in ${selector}`)
  }
  try {
    await win.loadURL(process.env.GB_MCP_URL!)
    await js('window.goodbuddy.updates.updateSettings({heartbeatEnabled:true})')
    await wait('!!document.querySelector(".composer textarea") && document.body.innerText.includes("Keep until confirmed")')
    await assertNoMode('.composer')
    const checkAttachmentPosition = async () => {
    const trigger = 'button[popovertarget="composer-attachment-picker"]'
    await click(trigger)
    await wait('document.querySelector("#composer-attachment-picker").matches(":popover-open")')
    const attachmentPositions = []
    for (const width of [1280, 800]) {
      win.setContentSize(width, 900)
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
      const position = await js<{ dx: number; gap: number; visible: boolean }>(`(() => {
        const button = document.querySelector('${trigger}').getBoundingClientRect();
        const menu = document.querySelector('#composer-attachment-picker').getBoundingClientRect();
        return { dx: menu.left - button.left, gap: button.top - menu.bottom,
          visible: menu.top >= 0 && menu.right <= innerWidth && menu.height > 0 };
      })()`)
      assert(position.visible && Math.abs(position.dx) <= 1 && Math.abs(position.gap - 4) <= 1, JSON.stringify({ width, ...position }))
      assert(await js(`(() => {
        const menu = document.querySelector('#composer-attachment-picker');
        const rows = [...menu.querySelectorAll('button')];
        return rows.length === 2 && menu.scrollHeight === menu.clientHeight && rows.every(row => {
          const range = document.createRange();
          range.selectNodeContents(row.lastChild);
          const label = range.getBoundingClientRect(), icon = row.querySelector('svg').getBoundingClientRect();
          const box = row.getBoundingClientRect();
          return range.getClientRects().length === 1 && icon.right <= label.left && label.right <= box.right &&
            label.top >= box.top && label.bottom <= box.bottom && icon.top < label.bottom &&
            icon.bottom > label.top && row.contains(document.elementFromPoint(label.x + label.width / 2, label.y + label.height / 2));
        });
      })()`), `Both attachment actions must fit on separate clickable rows at width ${width}`)
      attachmentPositions.push({ width, ...position })
    }
    await escape()
    await wait('!document.querySelector("#composer-attachment-picker").matches(":popover-open")')
    const originalOpen = dialog.showOpenDialog
    try {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [join(directory, 'GoodBuddy'), join(directory, 'logs')] })
      await click(trigger)
      await click('#composer-attachment-picker button:last-child')
      await wait('document.querySelectorAll(".composer-directory-chip").length === 2')
      assert(await js(`(() => {
        const chip = document.querySelector('.composer-directory-chip').getBoundingClientRect();
        const input = document.querySelector('.composer__input').getBoundingClientRect();
        const header = document.querySelector('.composer__input-header').getBoundingClientRect();
        return chip.left > input.left && chip.top > input.top && Math.abs(chip.left - header.left) < 1 && chip.bottom < header.top;
      })()`), 'Directory chips share the input header inset and have space above and below')
      await click('.composer-directory-chip button')
      await wait('document.querySelectorAll(".composer-directory-chip").length === 1')
    } finally { dialog.showOpenDialog = originalOpen }
    return attachmentPositions
    }
    await click('.composer__options-trigger')
    await wait('!!document.querySelector(".composer__options")')
    await assertNoMode('.composer__options')
    await escape()
    await click('.project-switcher__trigger')
    await click('.project-switcher__menu-settings')
    await wait('!!document.querySelector(".project-create-card")')
    await assertNoMode('.project-create-card')
    await escape()
    await wait('!document.querySelector(".project-create-card")')
    await click('button[aria-label="Settings"]')
    await wait('!!document.querySelector(".settings-tabs")')
    assert(await js('!document.querySelector("#settings-tab-security")'))
    await click('#settings-tab-platform-features')
    await wait('!!document.querySelector("#platform-features-tab-data-security")')
    await click('#platform-features-tab-data-security')
    const danger = '.settings-section--danger'
    await wait(`!!document.querySelector('${danger} > .danger-button')`)
    assert.equal(await js(`(() => {
      let e=document.querySelector('#settings-tab-platform-features').previousElementSibling;
      while (e && !e.matches('.settings-tabs__group-label')) e=e.previousElementSibling;
      return e?.textContent.trim();
    })()`), 'General')
    assert(preserved())
    await click(`${danger} > .danger-button`)
    await wait(`!!document.querySelector('${danger} .danger-actions')`)
    assert(preserved(), 'First click must not delete data')
    await click(`${danger} .danger-actions .secondary-button`)
    await wait(`!document.querySelector('${danger} .danger-actions')`)
    assert(preserved(), 'Cancel must preserve data')
    await click(`${danger} > .danger-button`)
    await click(`${danger} .danger-actions .danger-button`)
    await wait(`!document.querySelector('${danger} .danger-actions')`)
    assert.equal(preserved(), false, 'Confirmed clear must reach production IPC and SQLite')
    await win.loadURL(process.env.GB_MCP_URL!)
    await wait('!!document.querySelector(".composer textarea")')
    assert.equal(preserved(), false)
    assert(await js('!document.body.innerText.includes("Keep until confirmed")'))
    const modelAttempts = (globalThis as typeof globalThis & { overlayModelAttempts?: number }).overlayModelAttempts ?? 0
    assert.equal(modelAttempts, 0)
    const attachmentPositions = await checkAttachmentPosition()
    const longDirectory = join(directory, 'a-very-long-working-directory-name-that-must-be-truncated-in-the-message-footer')
    const directoryConversationId = randomUUID()
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    const imageAttachment = () => ({ id: randomUUID(), name: 'screenshot.png', size: 68, preview: 'screenshot', kind: 'image' as const, thumbnailUrl: png, contentUrl: png })
    const fileAttachment = () => ({ id: randomUUID(), name: 'server.log', size: 2048, preview: 'log', kind: 'text' as const })
    const now = Date.now()
    database.saveLocalConversations([{ header: { id: directoryConversationId, projectId: database.listProjects()[0]!.id,
      title: 'Directory footer', updatedAt: now }, messages: [
      { id: randomUUID(), role: 'user', state: 'complete', createdAt: now - 3, content: 'Image only message', attachments: [imageAttachment()] },
      { id: randomUUID(), role: 'user', state: 'complete', createdAt: now - 2, content: 'File only message', attachments: [fileAttachment()] },
      { id: randomUUID(), role: 'user', state: 'complete', createdAt: now - 1, content: 'Compare logs and source',
        attachments: [fileAttachment(), imageAttachment()], workingDirectories: [join(directory, 'logs'), longDirectory] }
    ] }])
    await win.loadURL(process.env.GB_MCP_URL!)
    await wait('[...document.querySelectorAll(".conversation-item")].some(e => e.textContent.includes("Directory footer"))')
    await js(`(() => {
      if (document.body.innerText.includes('Compare logs and source')) return
      [...document.querySelectorAll('.conversation-item')].find(e => e.textContent.includes('Directory footer')).click()
    })()`)
    await wait('document.querySelectorAll(".message--user .message-directory").length === 2')
    const messageDirectories = []
    for (const width of [1280, 800]) {
      win.setContentSize(width, 900)
      await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
      const layout = await js<Record<string, unknown>>(`(() => {
        const message = [...document.querySelectorAll('.message--user')].find(e => e.textContent.includes('Compare logs and source'));
        const body = message.querySelector('.message__body').getBoundingClientRect();
        const content = message.querySelector('.message__content').getBoundingClientRect();
        const list = message.querySelector('.message-directories');
        const box = list.getBoundingClientRect();
        const items = [...list.querySelectorAll('.message-directory')];
        const rects = items.map(item => item.getBoundingClientRect());
        const names = items.map(item => item.querySelector('.message-directory__name'));
        return {
          below: box.top >= content.bottom, rightAligned: Math.abs(box.right - body.right) <= 1,
          insideBody: box.left >= body.left - 1 && box.right <= body.right + 1,
          singleLine: rects.every(r => r.height < 28), maxItemWidth: Math.max(...rects.map(r => r.width)),
          longTruncated: names[1].scrollWidth > names[1].clientWidth,
          labels: names.map(name => name.textContent), titles: items.map(item => item.title)
        };
      })()`)
      assert(layout.below && layout.rightAligned && layout.insideBody && layout.singleLine &&
        (layout.maxItemWidth as number) <= 241 && layout.longTruncated, JSON.stringify({ width, ...layout }))
      assert.deepEqual(layout.titles, [join(directory, 'logs'), longDirectory])
      assert.equal((layout.labels as string[])[0], 'logs')
      messageDirectories.push({ width, ...layout })
      // Every user message: bubble first, then attachments, then directories; right aligned with one shared gap.
      const footers = await js<Array<Record<string, unknown>>>(`[...document.querySelectorAll('.message--user')].map(message => {
        const body = message.querySelector('.message__body');
        const bodyBox = body.getBoundingClientRect();
        const parts = [...body.children].filter(e => e.matches('.message__content, .message-attachments, .message-directories'));
        const boxes = parts.map(e => e.getBoundingClientRect());
        const cards = [...message.querySelectorAll('.message-attachment')].map(e => e.getBoundingClientRect());
        return {
          text: message.querySelector('.message__content').textContent.trim(),
          order: parts.map(e => e.className.split(' ').find(c => c.startsWith('message')).replace('markdown-content', '')),
          gaps: boxes.slice(1).map((box, i) => Math.round(box.top - boxes[i].bottom)),
          rightAligned: boxes.every(box => Math.abs(box.right - bodyBox.right) <= 1),
          cardsRightAligned: cards.length === 0 || Math.abs(Math.max(...cards.map(c => c.right)) - bodyBox.right) <= 1,
          fileCardHeight: Math.round(message.querySelector('.message-attachment--text')?.getBoundingClientRect().height ?? 0),
          imageVisible: !message.querySelector('.message-attachment--image') || message.querySelector('.message-attachment--image img').getBoundingClientRect().height > 0
        };
      })`)
      for (const footer of footers) {
        const expected = footer.text === 'Compare logs and source'
          ? ['message__content', 'message-attachments', 'message-directories']
          : ['message__content', 'message-attachments']
        assert.deepEqual(footer.order, expected, JSON.stringify({ width, footer }))
        assert((footer.gaps as number[]).every(gap => gap === 8) && footer.rightAligned && footer.cardsRightAligned && footer.imageVisible,
          JSON.stringify({ width, footer }))
        assert((footer.fileCardHeight as number) < 100, `File cards keep their own height next to images: ${JSON.stringify({ width, footer })}`)
      }
      messageDirectories.push({ width, footers })
    }
    await writeFile(join(directory, 'result.json'), JSON.stringify({ attachmentPositions, messageDirectories, composer: true, project: true,
      securityAbsent: true, generalClearData: true, cancelPreservedData: true, confirmedClear: true,
      persistedAfterReload: true, modelAttempts }))
  } finally { await dispose(); win.destroy(); database.close() }
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
