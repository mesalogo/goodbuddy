import { app, BrowserWindow, dialog } from 'electron'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout } from 'node:timers/promises'
import { DeviceSharingService } from '../../src/main/device-sharing-service'
import { registerDeviceSharingIpc } from '../../src/main/device-sharing-ipc'
import { RuntimeSettingsStore } from '../../src/main/runtime-settings-store'
import { publishPersonaAbilities, publishSharingModels, prepareAccountRegistration } from './sharing-model-fixture'

const directory = process.env.GB_SHARING_DIRECTORY!
app.setPath('userData', join(directory, 'profile'))
app.commandLine.appendSwitch('force-device-scale-factor', '1')
void app.whenReady().then(async () => {
  const file = join(directory, 'sharing-settings.json')
  // Reversible test cipher: the device gateway key must be stored as an encrypted profile key.
  const modelSettings = new RuntimeSettingsStore(join(directory, 'models.json'), {
    isAvailable: () => true, encrypt: value => Buffer.from(value).reverse(), decrypt: value => Buffer.from(value).reverse().toString('utf8')
  }, {})
  const service = new DeviceSharingService(file, 'electron-smoke', 10000, modelSettings)
  await service.saveSettings({ name: 'Sharing smoke device', serverUrl: process.env.GB_SHARING_URL! })
  const win = new BrowserWindow({ show: true, width: 1100, height: 850, webPreferences: {
    preload: join(directory, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false
  } })
  const dispose = registerDeviceSharingIpc(win, service)
  const errors: string[] = []
  win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
  const js = (code: string) => win.webContents.executeJavaScript(code)
  const wait = async (code: string, attempts = 300): Promise<void> => {
    for (let count = 0; count < attempts; count++) { if (await js(code)) return; await setTimeout(25) }
    throw new Error(`Timed out: ${code}; ${errors.join('\n')}`)
  }
  const click = async (text: string): Promise<void> => {
    await wait(`[...document.querySelectorAll('button')].some(e => e.textContent === ${JSON.stringify(text)} && !e.disabled)`)
    const rect = await js(`(() => { const e = [...document.querySelectorAll('button')].find(e=>e.textContent===${JSON.stringify(text)}); e.scrollIntoView({block:'center'}); const r=e.getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)} })()`)
    win.webContents.sendInputEvent({ type: 'mouseDown', ...rect, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', ...rect, button: 'left', clickCount: 1 })
  }
  const field = async (label: string, value: string, tag = 'input'): Promise<void> => {
    await js(`(() => { const e = [...document.querySelectorAll('label')].find(e => e.querySelector('span')?.textContent === ${JSON.stringify(label)}).querySelector(${JSON.stringify(tag)}); Object.getOwnPropertyDescriptor(${tag === 'select' ? 'HTMLSelectElement' : tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement'}.prototype,'value').set.call(e,${JSON.stringify(value)}); e.dispatchEvent(new Event('${tag === 'select' ? 'change' : 'input'}',{bubbles:true})); })()`)
  }
  /** Adds one option to a multiple select, as Ctrl+click does. */
  const choose = async (label: string, option: string): Promise<void> => {
    await js(`(() => { const e = [...document.querySelectorAll('label')].find(e => e.querySelector('span')?.textContent === ${JSON.stringify(label)}).querySelector('select[multiple]'); [...e.options].find(item => item.textContent === ${JSON.stringify(option)}).selected = true; e.dispatchEvent(new Event('change',{bubbles:true})); })()`)
  }
  try {
    await win.loadURL(process.env.GB_SHARING_RENDERER!)
    await wait(`!![...document.querySelectorAll('article')].find(e => e.textContent.includes('Device Sharing'))`)
    assert.equal(await js(`[...document.querySelectorAll('article')].find(e=>e.textContent.includes('Device Sharing')).querySelector('button').disabled`), true)
    await js(`document.querySelector('[aria-label="Device Sharing (Technical Preview) Application settings"]').click()`)
    await wait(`!!document.querySelector('input[role="switch"]')`)
    assert.equal(await js(`document.querySelector('input[role="switch"]').checked`), false)
    await js(`document.querySelector('input[role="switch"]').click()`)
    await wait(`document.querySelector('input[role="switch"]').checked`)
    await js(`document.querySelector('[aria-label="Back to application center"]').click()`)
    await wait(`!![...document.querySelectorAll('article')].find(e => e.textContent.includes('Device Sharing'))`)
    await js(`[...document.querySelectorAll('article')].find(e=>e.textContent.includes('Device Sharing')).querySelector('button').click()`)
    await click('Register this device')
    await wait(`!!document.querySelector('#sharing-devices + article') || document.querySelector('[aria-labelledby="sharing-devices"]').textContent.includes('Sharing smoke device')`)
    const catalog = await service.getCatalog()
    assert.equal(catalog.devices.length, 1)
    assert.equal(catalog.registrationStatus, 'approved')
    for (const theme of ['light', 'dark']) {
      await js(`document.documentElement.dataset.theme='${theme}'`)
      win.setContentSize(480, 700)
      await wait('window.innerWidth === 480')
      assert.equal(await js('document.documentElement.scrollWidth <= window.innerWidth'), true, 'narrow layout overflow')
    }
    assert.deepEqual(await new DeviceSharingService(file, 'restart').getSettings(), await service.getSettings())
    const keys = await publishSharingModels(directory, process.env.GB_SHARING_URL!, (await service.getSettings()).deviceId)
    const before = await modelSettings.getPublicSettings()
    // The device connects out: "Check now" in the real UI runs the same check as the background timer.
    await click('Check now')
    await wait(`(() => { const section = document.querySelector('[aria-labelledby="sharing-models"]'); return section.querySelectorAll('article').length === 2 && [...section.querySelectorAll('article')].every(e => e.textContent.includes('Applied')) && [...section.querySelectorAll('button')].map(e => e.textContent).join() === 'Check now' })()`, 1200)
    const status = await service.getDistributionStatus()
    assert.deepEqual(status?.items.map(item => [item.routeType, item.status]).sort(), [['custom', 'applied'], ['gateway', 'applied']], JSON.stringify(status))
    const after = await modelSettings.getPublicSettings()
    assert.equal(after.defaultModelProfileId, before.defaultModelProfileId)
    assert.equal(after.modelProfiles.length, before.modelProfiles.length + 2)
    await service.syncDistribution()
    assert.equal((await modelSettings.getPublicSettings()).modelProfiles.length, after.modelProfiles.length)
    const resolved = await modelSettings.getResolvedSettings()
    const imported = resolved.modelProfiles.filter(item => !before.modelProfiles.some(old => old.id === item.id))
    const gatewayProfile = imported.find(profile => profile.name.startsWith('Gateway import'))!
    assert.ok(gatewayProfile.apiKey, 'device gateway key stored in the managed profile')
    assert.equal((await readFile(join(directory, 'models.json'), 'utf8')).includes(gatewayProfile.apiKey!), false)
    let calls = 0
    for (const profile of imported) {
      const key = profile === gatewayProfile ? (keys.size ? profile.apiKey : undefined) : keys.get('Custom import')
      if (!key) continue
      calls++
      const response = await fetch(`${profile.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: profile.modelName, messages: [{ role: 'user', content: 'Reply with OK only.' }], max_tokens: 16, stream: false }),
        signal: AbortSignal.timeout(60000) })
      assert.equal(response.ok, true, `Distributed model HTTP ${response.status}`)
      const result = await response.json() as { choices?: { message?: { content?: string } }[] }
      assert.ok(result.choices?.[0]?.message?.content)
    }
    console.log(`SHARING_MODEL_DISTRIBUTION_OK: heartbeat -> model-configs -> device gateway key -> managed profiles -> receipt -> pushed read-only UI; unchanged revision is a no-op; real text calls=${calls}`)
    const account = await prepareAccountRegistration(process.env.GB_SHARING_URL!)
    await click('Register this device')
    await wait(`document.documentElement.dataset.notification.includes('Sharing HTTP 403')`)
    await click('Username and password')
    await field('Member username', account.username)
    await field('Member password', 'wrong-registration-password')
    await click('Register this device')
    await wait(`document.documentElement.dataset.notification.includes('Sharing HTTP 401') && !document.querySelector('input[type=password]').value`)
    await field('Member password', account.password)
    await click('Register this device')
    await wait(`document.body.textContent.includes('Device linked to member: Registration member') && document.querySelector('.device-sharing').getAttribute('aria-busy') === 'false'`)
    assert.equal(await js(`document.querySelector('input[type=password]').value`), '')
    assert.deepEqual(await account.ownedDeviceIds(), [(await service.getSettings()).deviceId])
    assert.equal((await new DeviceSharingService(file, 'restart').getCatalog()).authenticationMode, 'account')
    assert.equal((await readFile(file, 'utf8')).includes(account.password), false)
    assert.equal((await readFile(file + '.credentials', 'utf8')).includes(account.password), false)
    console.log('SHARING_ACCOUNT_REGISTRATION_OK: anonymous policy denial -> invalid password -> account binding -> password cleared -> persisted device proof and owner')
    if (process.env.GOODBUDDY_SHARING_MODEL_ENV) {
      win.setContentSize(1100, 850)
      const abilities = await publishPersonaAbilities(process.env.GB_SHARING_URL!, account.memberId)
      await click('Digital personas')
      await click('Create shared persona')
      await field('Persona name', 'Hosted GB persona')
      await field('Role and answering rules', 'You are a clearly labeled AI assistant. Answer only from the provided material, in one short sentence.', 'textarea')
      const models = (await service.getPersonas()).models
      assert.ok(models.length)
      await field('Server model', models[0]!.id, 'select')
      await field('Publishing status', 'published', 'select')
      await choose('Instruction skills', 'Product terms · 1.0.0')
      await choose('Instruction skills', 'Support tone · 1.0.0')
      await choose('External knowledge bases', 'Partner wiki')
      // Test Host stand-in for the system file dialog; the upload itself is real.
      const knowledgeFile = join(directory, 'partner-support.md')
      await writeFile(knowledgeFile, '# Partner support\n\nThe partner support code is ORCHID-58.\n')
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [knowledgeFile] })) as typeof dialog.showOpenDialog
      await click('Add local files')
      await wait(`document.body.textContent.includes('partner-support.md')`)
      await click('Review and save')
      await wait(`document.body.textContent.includes('Local files to upload') && document.body.textContent.includes('partner-support.md · Persona answers only')`)
      assert.equal((await service.getPersonas()).sources.some(item => item.name === 'partner-support'), false, 'nothing is uploaded before confirmation')
      await click('Confirm and save')
      await wait(`document.documentElement.dataset.notification === 'Persona configuration saved to the server'`, 600)
      await click('Chat with persona')
      await field('Ask the persona', 'What is the partner support code?', 'textarea')
      await click('Send question')
      await wait(`document.querySelector('[aria-label="Persona chat"]').textContent.includes('AI answer')`, 2400)
      assert.match(await js(`document.querySelector('[aria-label="Persona chat"] .device-sharing__answer').textContent`), /ORCHID-58/)
      assert.match(await js(`document.querySelector('[aria-label="Persona chat"]').textContent`), /partner-support\.md/)
      const answered = await js(`document.querySelector('[aria-label="Persona chat"]').textContent`) as string
      for (const text of ['Skill loaded: Product terms · 1.0.0', 'Skill loaded: Support tone · 1.0.0', '[S2] Partner wiki · sla.md', 'Partner support answers within 4 hours.']) assert.ok(answered.includes(text), text)
      assert.deepEqual(abilities.queries, ['What is the partner support code?'])
      if (process.env.GB_SHARING_CAPTURE) await writeFile(process.env.GB_SHARING_CAPTURE, (await win.webContents.capturePage()).toPNG())
      const catalog = await new DeviceSharingService(file, 'restart').getPersonas()
      assert.deepEqual(catalog.personas[0]!.skillVersionIds.map(id => catalog.skills.find(item => item.versionId === id)?.name), ['Product terms', 'Support tone'])
      assert.deepEqual(catalog.personas[0]!.knowledgeBaseIds, catalog.knowledgeBases.map(item => item.id))
      await abilities.close()
      const uploaded = catalog.sources.find(item => item.name === 'partner-support')
      assert.equal(uploaded?.owned, true)
      assert.deepEqual(catalog.personas[0]!.sourceAccess, { [uploaded!.id]: 'answer' })
      const personas = catalog.personas
      assert.equal(personas.length, 1)
      assert.equal(personas[0]!.origin, 'device')
      assert.equal(personas[0]!.execution, 'server')
      assert.equal(personas[0]!.sourceDeviceId, (await service.getSettings()).deviceId)
      for (const theme of ['light', 'dark']) {
        await js(`document.documentElement.dataset.theme='${theme}'`)
        win.setContentSize(480, 700)
        await wait('window.innerWidth === 480')
        assert.equal(await js('document.documentElement.scrollWidth <= window.innerWidth'), true, 'persona narrow overflow')
      }
      await click('Withdraw sharing'); await click('Confirm withdrawal')
      await wait(`document.documentElement.dataset.notification === 'Persona withdrawn'`)
      assert.equal((await service.getPersonas()).personas[0]!.status, 'revoked')
      await assert.rejects(service.chatPersona({ id: personas[0]!.id, message: 'Hello', requestId: crypto.randomUUID() }), /409/)
      console.log('SHARING_PERSONAS_OK: real UI -> ordered Skills, external knowledge base and local file picked -> preview -> Main multipart upload -> answer-only source -> server-hosted publication -> model answer from uploaded file with external citation -> restarted client reads provenance -> withdrawal rejects chat; light/dark 480px; persona model calls=1')
    }
    assert.equal(errors.length, 0, errors.join('\n'))
    console.log('SHARING_ELECTRON_OK: application center -> register -> approved device list; persisted identity; light/dark 480px; real ShareServer')
  } finally { dispose(); win.destroy() }
}).then(() => app.exit(0), error => { console.error(error); app.exit(1) })
