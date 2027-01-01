// @vitest-environment node
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { defaultShareServerUrl, DeviceSharingService, managedModelProfileId } from './device-sharing-service'
import type { SharingDevice, SharingModelDistribution, SharingRemoteTask } from '../shared/device-sharing-contracts'
import { RuntimeSettingsStore } from './runtime-settings-store'

const cleanup: (() => Promise<unknown>)[] = []
const cipher = { isAvailable: () => true, encrypt: (value: string) => Buffer.from(value).reverse(), decrypt: (value: Buffer) => Buffer.from(value).reverse().toString('utf8') }
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })
async function setup(timeout = 1000) {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-sharing-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const devices: SharingDevice[] = []
  const models: SharingModelDistribution = { revision: 'r1', gatewayKeyActive: true, items: [] }
  const heartbeatExtra: { checkIntervalSeconds?: number; tasks?: SharingRemoteTask[] } = {}
  const catalogOverrides: { signedIn?: boolean; apps?: unknown[] } = {}
  const requests: { path: string; method: string; body: Record<string, unknown>; protocols?: string | string[] }[] = []
  const remoteTaskHeaders: (string | string[] | undefined)[] = []
  const pathFailures = new Map<string, { status: number; code: string }>()
  let issuedKeys = 0
  let failure = 0
  let stall = false
  const authorizations: (string | undefined)[] = []
  const server = createServer(async (request, response) => {
    if (stall) return
    if (failure) { response.writeHead(failure).end(); return }
    authorizations.push(request.headers.authorization)
    const buffers: Buffer[] = []
    for await (const chunk of request) buffers.push(Buffer.from(chunk))
    const body = JSON.parse(Buffer.concat(buffers).toString() || '{}')
    const path = request.url!
    requests.push({ path, method: request.method!, body, protocols: request.headers['x-goodbuddy-model-protocols'] })
    if (path.endsWith('/heartbeat')) remoteTaskHeaders.push(request.headers['x-goodbuddy-remote-tasks'])
    let value: unknown
    const failed = [...pathFailures].find(([suffix]) => path.endsWith(suffix))
    if (failed) { response.writeHead(failed[1].status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: failed[1].code, message: 'test failure' })); return }
    if (path.endsWith('/heartbeat')) value = { configRevision: models.revision, gatewayKeyActive: models.gatewayKeyActive, at: '2026-12-01T00:00:00.000Z', ...heartbeatExtra }
    else if (path.endsWith('/gateway-key')) {
      if (!models.items.some(item => item.routeType === 'gateway')) { response.writeHead(409, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: 'NO_GATEWAY_CONFIG' })); return }
      models.gatewayKeyActive = true
      value = { key: `device-key-${++issuedKeys}`, keyId: crypto.randomUUID(), modelIds: ['alias'] }
      response.statusCode = 201
    } else if (path.endsWith('/receipts') || path.endsWith('/task-receipts')) { response.writeHead(204).end(); return }
    else if (path.endsWith('/devices/register')) {
      value = { ...body, registrationStatus: 'approved', registeredAt: '2026-10-01', updatedAt: '2026-10-01' }
      devices.splice(0, devices.length, value as SharingDevice)
    } else if (path.endsWith('/status')) value = devices[0]
    else if (path.endsWith('/devices')) value = { devices }
    else if (path.endsWith('/model-configs')) value = models
    else if (path.endsWith('/catalog')) value = { apps: [storeApp(path.includes('/public/') ? 'public' : 'device')], ...catalogOverrides }
    else { response.writeHead(404).end(); return }
    response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(value))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()) }))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  const file = join(directory, 'settings.json')
  const modelsFile = join(directory, 'models.json')
  const modelSettings = new RuntimeSettingsStore(modelsFile, cipher, {})
  const changes: number[] = []
  const service = new DeviceSharingService(file, 'test-version', timeout, modelSettings, () => { changes.push(1) })
  await service.saveSettings({ name: 'Desktop', serverUrl: url })
  return { service, file, modelsFile, url, requests, remoteTaskHeaders, devices, models, heartbeatExtra, catalogOverrides, modelSettings, authorizations, changes,
    restart: () => new DeviceSharingService(file, 'restarted', timeout, modelSettings),
    failPath: (suffix: string, status = 0, code = 'TEST') => { if (status) pathFailures.set(suffix, { status, code }); else pathFailures.delete(suffix) },
    fail: (code: number) => { failure = code }, stall: () => { stall = true } }
}

function item(routeType: 'gateway' | 'custom', id: string = routeType, overrides: Partial<SharingModelDistribution['items'][number]> = {}): SharingModelDistribution['items'][number] {
  return { id, releaseId: `${id}-release`, name: `${routeType} config`, version: '1', model: 'chat', baseURL: `http://192.168.0.2/${routeType}/v1`,
    protocol: 'openai-chat-completions', routeType, authentication: 'client-supplied-api-key', ...overrides }
}
const storeApp = (name: string) => ({ id: name, name, description: '', category: 'runtime', publisher: 'Ops', versions: [{ version: '1.12.0' }] })
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const paths = (requests: { path: string }[]) => requests.map(request => request.path.replace('/api/v1/device-sharing/', ''))

it('applies a changed revision automatically: one device key for gateway items, custom items keep the user key', async () => {
  const context = await setup()
  const { service, models, modelSettings, url, requests, file, changes } = context
  await service.registerDevice()
  const before = await modelSettings.getPublicSettings()
  const customId = managedModelProfileId(url, 'custom')
  // A profile imported manually by the previous client version becomes managed instead of duplicated.
  await modelSettings.applyManagedModelProfiles({ upserts: [{ id: customId, name: 'Old import', baseUrl: 'http://192.168.0.9/v1', modelName: 'old', protocol: 'openai-chat-completions', apiKey: { action: 'replace', value: 'user-key' } }], removeIds: [] })
  models.items.push(item('gateway'), item('gateway', 'gateway-2', { model: 'chat-2' }), item('custom'))
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'gateway-key', 'receipts'])
  expect(requests.map(request => request.protocols)).toEqual([...Array(3).fill('openai-chat-completions,openai-responses,anthropic-messages,gemini-generate-content'), undefined])
  expect(requests[0]!.body).toEqual({ appVersion: 'test-version', platform: process.platform })
  expect(requests[3]!.body).toEqual({ revision: 'r1', results: models.items.map(entry => ({ id: entry.id, releaseId: entry.releaseId, status: 'applied' })) })
  const resolved = await modelSettings.getResolvedSettings()
  expect(resolved.modelProfiles).toHaveLength(before.modelProfiles.length + 3)
  expect(resolved.modelProfiles.find(profile => profile.id === managedModelProfileId(url, 'gateway'))).toMatchObject({ name: 'gateway config · chat', baseUrl: 'http://192.168.0.2/gateway/v1', apiKey: 'device-key-1' })
  expect(resolved.modelProfiles.find(profile => profile.id === managedModelProfileId(url, 'gateway-2'))).toMatchObject({ modelName: 'chat-2', apiKey: 'device-key-1' })
  expect(resolved.modelProfiles.find(profile => profile.id === customId)).toMatchObject({ name: 'custom config · chat', baseUrl: 'http://192.168.0.2/custom/v1', modelName: 'chat', apiKey: 'user-key' })
  expect(resolved.defaultModelProfileId).toBe(before.defaultModelProfileId)
  expect(changes).toHaveLength(1)
  const stored = JSON.parse(await readFile(file, 'utf8'))
  expect(stored).toMatchObject({ version: 1, modelDistribution: { serverUrl: url, appliedRevision: 'r1' } })
  expect(stored.modelDistribution.modelProfileIds).toHaveLength(3)
  expect(await readFile(file, 'utf8')).not.toContain('device-key')
  expect(await service.getDistributionStatus()).toMatchObject({ serverUrl: url, status: 'applied', items: [{ id: 'gateway', status: 'applied' }, { id: 'gateway-2' }, { id: 'custom', routeType: 'custom' }] })

  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat'])
  // A restart shows the applied revision without issuing another key.
  const restarted = context.restart()
  requests.length = 0
  await restarted.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs'])
  expect(await restarted.getDistributionStatus()).toMatchObject({ status: 'applied', items: [{ status: 'applied' }, { status: 'applied' }, { status: 'applied' }] })
})

it('re-issues the device key when the server reports it inactive and deletes items that are no longer distributed', async () => {
  const { service, models, modelSettings, url, requests, file } = await setup()
  await service.registerDevice()
  models.items.push(item('gateway'), item('custom'))
  await service.syncDistribution()
  models.gatewayKeyActive = false
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'gateway-key', 'receipts'])
  expect((await modelSettings.getResolvedSettings()).modelProfiles.find(profile => profile.id === managedModelProfileId(url, 'gateway'))?.apiKey).toBe('device-key-2')
  models.items = [item('custom')]; models.revision = 'r2'
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'receipts'])
  const ids = (await modelSettings.getPublicSettings()).modelProfiles.map(profile => profile.id)
  expect(ids).not.toContain(managedModelProfileId(url, 'gateway'))
  expect(ids).toContain(managedModelProfileId(url, 'custom'))
  expect(JSON.parse(await readFile(file, 'utf8')).modelDistribution).toEqual({ serverUrl: url, appliedRevision: 'r2', modelProfileIds: [managedModelProfileId(url, 'custom')] })
})

it('reports failures without advancing the applied revision and retries whole-run failures on the next tick', async () => {
  const context = await setup()
  const { service, models, requests, file, failPath } = context
  await service.registerDevice()
  models.items.push(item('gateway'))
  failPath('/receipts', 500)
  await service.syncDistribution()
  expect(await service.getDistributionStatus()).toMatchObject({ status: 'failed', message: expect.stringContaining('HTTP 500') })
  expect(JSON.parse(await readFile(file, 'utf8')).modelDistribution.appliedRevision).toBeUndefined()
  failPath('/receipts')
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'gateway-key', 'receipts'])
  expect(JSON.parse(await readFile(file, 'utf8')).modelDistribution.appliedRevision).toBe('r1')

  // An item the local settings reject is reported; the same revision is not re-applied
  // every minute (that would rotate the device key), but a restart retries it.
  models.items.push(item('custom', 'bad', { model: 'bad model' })); models.revision = 'r2'
  requests.length = 0
  await service.syncDistribution()
  expect(requests.at(-1)!.body.results).toEqual([
    { id: 'gateway', releaseId: 'gateway-release', status: 'applied' },
    { id: 'bad', releaseId: 'bad-release', status: 'failed', message: expect.stringContaining('modelName') }
  ])
  expect(await service.getDistributionStatus()).toMatchObject({ status: 'failed', items: [{ status: 'applied' }, { status: 'failed' }] })
  expect(JSON.parse(await readFile(file, 'utf8')).modelDistribution.appliedRevision).toBe('r1')
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat'])
  requests.length = 0
  await context.restart().syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'gateway-key', 'receipts'])
})

it('reads the store as this device and falls back to public entries only when the device has no access', async () => {
  const { service, url, requests, authorizations, failPath } = await setup()
  const unregistered = await service.getStoreCatalog()
  expect(unregistered).toEqual({ serverUrl: url, member: false, apps: [{ ...storeApp('public'), versions: [{ version: '1.12.0', artifacts: [] }] }] })
  expect(requests.map(request => request.path)).toEqual(['/api/v1/public/catalog'])
  expect(authorizations.at(-1)).toBeUndefined()

  await service.registerDevice()
  const registered = await service.getStoreCatalog()
  expect(registered.apps[0]!.name).toBe('device')
  expect(registered.headers).toEqual({ Authorization: authorizations.at(-1), 'X-Device-Id': (await service.getSettings()).deviceId })

  // Not approved, or a ShareServer without the device store.
  for (const status of [401, 403, 404]) {
    failPath('/store/catalog', status)
    const fallback = await service.getStoreCatalog()
    expect(fallback.apps[0]!.name).toBe('public')
    expect(fallback.headers).toBeUndefined()
    expect(authorizations.at(-1)).toBeUndefined()
  }
  failPath('/store/catalog', 500)
  requests.length = 0
  await expect(service.getStoreCatalog()).rejects.toThrow('HTTP 500')
  expect(paths(requests)).toEqual(['store/catalog'])
  failPath('/store/catalog', 404)
  failPath('/public/catalog', 503)
  await expect(service.getStoreCatalog()).rejects.toThrow('HTTP 503')
})

it('reports no ShareServer instead of an error until an address was entered', async () => {
  const { service, file } = await setup()
  const offline = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
  cleanup.push(async () => offline.mockRestore())
  await expect(service.getStoreCatalog()).rejects.toThrow('fetch failed')
  const fresh = new DeviceSharingService(`${file}.new`, 'test-version')
  expect(await fresh.getStoreCatalog()).toEqual({ serverUrl: defaultShareServerUrl, member: false, connected: false, apps: [] })
  // Reading the store never registers the device.
  await expect(readFile(`${file}.new.credentials`, 'utf8')).rejects.toThrow('ENOENT')
})

it('leaves out an unreadable Skill entry without hiding the rest of the store', async () => {
  const { service, catalogOverrides } = await setup()
  const skill = { skillId: 'minutes', size: 378, sha512: `sha512-${'A'.repeat(86)}==`, url: '/api/v1/public/skills/minutes' }
  const entry = (name: string, value: unknown) => ({ ...storeApp(name), category: 'skill', versions: [{ version: '1.0.0', platform: 'all', skill: value }] })
  catalogOverrides.signedIn = true
  catalogOverrides.apps = [
    entry('good', skill),
    entry('bad-id', { ...skill, skillId: '../minutes' }),
    entry('external-url', { ...skill, url: 'https://example.com/minutes.zip' }),
    entry('bad-hash', { ...skill, sha512: 'sha512-short' }),
    entry('too-large', { ...skill, size: 11 * 1024 ** 2 }),
    storeApp('runtime')
  ]
  await service.registerDevice()
  const catalog = await service.getStoreCatalog()
  expect(catalog.member).toBe(true)
  expect(catalog.apps.map(app => [app.name, app.versions[0]!.skill])).toEqual([
    ['good', skill], ['bad-id', undefined], ['external-url', undefined], ['bad-hash', undefined], ['too-large', undefined], ['runtime', undefined]
  ])
})

it('leaves out an unusable MCP address without hiding the entry', async () => {
  const { service, catalogOverrides } = await setup()
  const mcp = { url: '/api/v1/device-sharing/store/mcp/search', toolCount: 3 }
  catalogOverrides.apps = [
    { ...storeApp('good'), mcp },
    { ...storeApp('external'), mcp: { ...mcp, url: 'https://example.com/api/v1/device-sharing/store/mcp/search' } },
    { ...storeApp('other-path'), mcp: { ...mcp, url: '/mcp-proxy/search' } },
    { ...storeApp('bad-count'), mcp: { ...mcp, toolCount: -1 } }
  ]
  expect((await service.getStoreCatalog()).apps.map(app => [app.name, app.mcp])).toEqual([
    ['good', mcp], ['external', undefined], ['other-path', undefined], ['bad-count', undefined]
  ])
})

it('gives the device credentials only to MCP services of the current ShareServer', async () => {
  const { service, url, authorizations } = await setup()
  const mcpUrl = `${url}/api/v1/device-sharing/store/mcp/search`
  await expect(service.getStoreMcpHeaders(mcpUrl)).rejects.toThrow('注册当前设备')
  await service.registerDevice()
  await service.getStoreCatalog()
  await expect(service.getStoreMcpHeaders(mcpUrl)).resolves.toEqual({ Authorization: authorizations.at(-1), 'X-Device-Id': (await service.getSettings()).deviceId })
  for (const other of ['http://example.com/api/v1/device-sharing/store/mcp/search', `${url}/api/v1/device-sharing/store/mcp/../catalog`]) {
    await expect(service.getStoreMcpHeaders(other)).rejects.toThrow('不属于当前连接的 ShareServer')
  }
  await service.saveSettings({ name: 'Desktop', serverUrl: (await setup()).url })
  await expect(service.getStoreMcpHeaders(mcpUrl)).rejects.toThrow('不属于当前连接的 ShareServer')
})

it('skips quietly while unregistered or not approved and never requests a key without gateway items', async () => {
  const { service, models, requests, failPath } = await setup()
  await service.syncDistribution()
  expect(requests).toEqual([])
  await service.registerDevice()
  failPath('/heartbeat', 403)
  requests.length = 0
  await service.syncDistribution()
  expect(await service.getDistributionStatus()).toBeNull()
  expect(paths(requests)).toEqual(['heartbeat'])
  failPath('/heartbeat')
  models.items.push(item('custom'))
  requests.length = 0
  await service.syncDistribution()
  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'receipts'])
  expect(await service.getDistributionStatus()).toMatchObject({ status: 'applied' })
})

it('runs one apply at a time and removes the previous server profiles after a server change', async () => {
  const first = await setup()
  const { service, models, modelSettings, url, file } = first
  await service.registerDevice()
  models.items.push(item('custom'))
  await Promise.all([service.syncDistribution(), service.syncDistribution()])
  expect(first.requests.filter(request => request.path.endsWith('/model-configs'))).toHaveLength(1)
  const second = await setup()
  second.models.items.push(item('custom'))
  await service.saveSettings({ name: 'Desktop', serverUrl: second.url })
  expect(await service.getDistributionStatus()).toBeNull()
  await service.registerDevice()
  await service.syncDistribution()
  const ids = (await modelSettings.getPublicSettings()).modelProfiles.map(profile => profile.id)
  expect(ids).not.toContain(managedModelProfileId(url, 'custom'))
  expect(ids).toContain(managedModelProfileId(second.url, 'custom'))
  expect(JSON.parse(await readFile(file, 'utf8')).modelDistribution.serverUrl).toBe(second.url)
})

it('starts with an immediate check, triggers after registration and stops on shutdown', async () => {
  const { service, models, requests } = await setup()
  models.items.push(item('custom'))
  service.startDistributionSync()
  await service.registerDevice()
  await expect.poll(() => paths(requests).includes('receipts')).toBe(true)
  await service.stopDistributionSync()
  requests.length = 0
  await service.saveSettings({ name: 'Renamed', serverUrl: 'http://127.0.0.1:9' })
  expect(requests).toEqual([])
})

it('executes allowlisted remote tasks from heartbeat and reports one receipt batch', async () => {
  const context = await setup()
  const { service, heartbeatExtra, requests, models } = context
  await service.registerDevice()
  models.items.push(item('custom'))
  requests.length = 0
  const tasks: SharingRemoteTask[] = [
    { id: crypto.randomUUID(), batchId: crypto.randomUUID(), name: 'Refresh client', operation: 'refresh-model-config' },
    { id: crypto.randomUUID(), batchId: crypto.randomUUID(), name: 'Inspect client', operation: 'device-diagnostics' }
  ]
  heartbeatExtra.tasks = tasks

  await service.syncDistribution()

  expect(paths(requests)).toEqual(['heartbeat', 'model-configs', 'receipts', 'task-receipts'])
  const taskReceipt = requests.find(request => request.path.endsWith('/task-receipts'))
  expect(taskReceipt?.body).toEqual({ results: [
    { taskId: tasks[0]!.id, status: 'completed', result: '已刷新 1 个模型配置。' },
    { taskId: tasks[1]!.id, status: 'completed', result: expect.stringContaining('"platform":"') }
  ] })
})

it('schedules the next check from the server interval and reports a failed manual check', async () => {
  const { service, heartbeatExtra, requests, failPath } = await setup()
  await service.registerDevice()
  heartbeatExtra.checkIntervalSeconds = 1
  const timeout = vi.spyOn(globalThis, 'setTimeout')
  try {
    service.startDistributionSync()
    await expect.poll(() => paths(requests).includes('heartbeat')).toBe(true)
    // Clamped to the 15 s minimum; the device keeps connecting out on its own schedule.
    await expect.poll(() => timeout.mock.calls.some(([, delay]) => delay === 15_000)).toBe(true)
    heartbeatExtra.checkIntervalSeconds = 120
    expect(await service.checkDistributionNow()).toMatchObject({ status: 'applied', items: [] })
    expect(timeout.mock.calls.at(-1)?.[1]).toBe(120_000)
    failPath('/heartbeat', 503)
    await expect(service.checkDistributionNow()).rejects.toThrow('503')
    failPath('/heartbeat')
    await expect(service.checkDistributionNow()).resolves.toMatchObject({ status: 'applied' })
  } finally {
    timeout.mockRestore()
    await service.stopDistributionSync()
  }
})

it('persists one identity across concurrent first reads, saves and restarts without accepting renderer identity', async () => {
  const setupResult = await setup()
  const file = `${setupResult.file}.first-read`
  const url = setupResult.url
  const service = new DeviceSharingService(file, 'test-version')
  const [first, second] = await Promise.all([service.getSettings(), service.getSettings()])
  expect(first.deviceId).toBe(second.deviceId)
  await service.saveSettings({ name: 'Renamed', serverUrl: `${url}/` })
  expect(await new DeviceSharingService(file, 'v2').getSettings()).toEqual({ ...first, name: 'Renamed', serverUrl: url })
  await expect(service.saveSettings({ name: 'Bad', serverUrl: url, deviceId: 'forged' })).rejects.toThrow()
  expect(JSON.parse(await readFile(file, 'utf8')).deviceId).toBe(first.deviceId)
  await writeFile(file, '{broken')
  await expect(new DeviceSharingService(file, 'v2').getSettings()).rejects.toThrow()
  expect(await readFile(file, 'utf8')).toBe('{broken')
})

it('uses the exact HTTP contract for registration and the catalog of registered devices', async () => {
  const { service, requests, failPath } = await setup()
  const device = await service.registerDevice()
  expect(requests[0]).toEqual({ path: '/api/v1/device-sharing/devices/register', method: 'POST', body: {
    id: device.id, name: 'Desktop', platform: process.platform, appVersion: 'test-version'
  } })
  requests.length = 0
  expect(await service.getCatalog()).toEqual({ devices: [device], registrationStatus: 'approved' })
  expect(paths(requests)).toEqual(['status', 'devices'])
  // A credential the server no longer knows means this device must register again.
  failPath('/status', 401, 'DEVICE_CREDENTIAL_INVALID')
  expect(await service.getCatalog()).toEqual({ devices: [], registrationStatus: 'unregistered' })
  failPath('/status', 401)
  await expect(service.getCatalog()).rejects.toThrow('HTTP 401')
})

it('preserves HTTP failure status and bounds a stalled request', async () => {
  const { service, fail, stall } = await setup(50)
  await service.registerDevice()
  fail(503)
  await expect(service.getCatalog()).rejects.toThrow('HTTP 503')
  fail(0); stall()
  await expect(service.registerDevice()).rejects.toThrow(/timeout/i)
})

it('persists a per-server credential across restart without exposing it in settings', async () => {
  const { service, file, authorizations, url } = await setup()
  expect((await service.getCatalog()).registrationStatus).toBe('unregistered')
  await service.registerDevice()
  const first = authorizations[0]
  expect(first).toMatch(/^Bearer [a-f0-9]{64}$/)
  expect(await service.officeHeaders(url)).toEqual({ Authorization: first, 'X-Device-Id': (await service.getSettings()).deviceId })
  await new DeviceSharingService(file, 'v2').registerDevice()
  expect(authorizations[1]).toBe(first)
  expect(JSON.stringify(await service.getSettings())).not.toContain(first!.slice(7))
  const other = await setup()
  await expect(service.officeHeaders(other.url)).rejects.toThrow()
  await service.saveSettings({ serverUrl: other.url, name: 'Desktop' })
  await service.registerDevice()
  expect(other.authorizations[0]).not.toBe(first)
  await service.saveSettings({ serverUrl: url, name: 'Desktop' })
  await service.registerDevice()
  expect(authorizations.at(-1)).toBe(first)
})

it('returns pending, rejected and disabled status without requesting the protected catalog', async () => {
  const { service, devices, requests } = await setup()
  await service.registerDevice()
  for (const status of ['pending', 'rejected', 'disabled'] as const) {
    devices[0]!.registrationStatus = status
    requests.length = 0
    expect(await service.getCatalog()).toEqual({ devices: [], registrationStatus: status })
    expect(requests.map(r => r.path)).toEqual(['/api/v1/device-sharing/status'])
  }
})

it('sends account credentials only in registration and never persists or exposes the password', async () => {
  const { service, file, requests } = await setup()
  const password = 'test-only-member-password'
  const result = await service.registerDevice({ mode: 'account', username: 'member-one', password })
  expect(requests[0]!.body.authentication).toEqual({ mode: 'account', username: 'member-one', password })
  expect(JSON.stringify(result)).not.toContain(password)
  expect(await readFile(file, 'utf8')).not.toContain(password)
  expect(await readFile(`${file}.credentials`, 'utf8')).not.toContain(password)
  await service.getCatalog()
  expect(requests.slice(1).every(request => !Object.hasOwn(request.body, 'authentication'))).toBe(true)
  await expect(service.registerDevice({ mode: 'account', username: 'member-one', password: '' })).rejects.toThrow()
})

it('restores the authenticated member context from the server status response', async () => {
  const { service, devices } = await setup()
  await service.registerDevice()
  devices[0]!.authenticationMode = 'account'
  devices[0]!.member = { id: 'member-1', username: 'member-one', displayName: 'Member one' }
  expect(await service.getCatalog()).toMatchObject({ authenticationMode: 'account', member: { username: 'member-one' } })
})

it('uploads a picked knowledge file as multipart with the device credential and rejects oversized files locally', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-persona-knowledge-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  let received: { type?: string; auth?: string; body: string } | undefined
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    received = { type: request.headers['content-type'], auth: request.headers.authorization, body: Buffer.concat(chunks).toString() }
    response.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'source', name: 'notes', kind: 'knowledge', owned: true }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise(resolve => server.close(resolve)))
  const filePath = join(directory, 'sharing.json')
  const service = new DeviceSharingService(filePath, 'test')
  const serverUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  await service.saveSettings({ name: 'Desktop', serverUrl })
  await writeFile(`${filePath}.credentials`, JSON.stringify({ [serverUrl]: 'c'.repeat(64) }))
  const file = join(directory, 'notes.md')
  await writeFile(file, 'Support code ORCHID-58')
  await expect(service.uploadPersonaKnowledge(file)).resolves.toEqual({ id: 'source', name: 'notes', kind: 'knowledge', owned: true })
  expect(received?.type).toMatch(/^multipart\/form-data; boundary=/)
  expect(received?.auth).toBe(`Bearer ${'c'.repeat(64)}`)
  expect(received?.body).toContain('filename="notes.md"')
  expect(received?.body).toContain('Support code ORCHID-58')
  const huge = join(directory, 'huge.pdf')
  await writeFile(huge, Buffer.alloc(10 * 1024 * 1024 + 1))
  received = undefined
  await expect(service.uploadPersonaKnowledge(huge)).rejects.toThrow('10 MiB')
  expect(received).toBeUndefined()
})

it('shares file-backed knowledge documents as multipart upserts, compares local checksums and requires a member account', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-shared-knowledge-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const received: { method: string; path: string; type?: string; body: string }[] = []
  let resources: Record<string, unknown>[] = []
  let accountRequired = false
  const resource = (overrides: Record<string, unknown>) => ({ id: 'r1', name: 'Notes', key: 'kb:d1', collection: 'Team KB', version: 1, filename: 'notes.md', size: 5, sha256: sha('Alpha'), updatedAt: '2026-12-01T00:00:00.000Z', ...overrides })
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    received.push({ method: request.method!, path: request.url!, type: request.headers['content-type'], body: Buffer.concat(chunks).toString() })
    const json = (status: number, value: unknown) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    if (accountRequired) return json(403, { code: 'DEVICE_ACCOUNT_REQUIRED', message: '需要成员账号' })
    if (request.method === 'GET') return json(200, { resources })
    if (request.method === 'PUT') return json(200, { resource: resource({}), changed: true })
    return json(200, { deleted: true })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(() => new Promise(resolve => server.close(resolve)))
  const notes = join(directory, 'notes.md'), huge = join(directory, 'huge.pdf')
  await writeFile(notes, 'Alpha')
  await writeFile(huge, Buffer.alloc(10 * 1024 * 1024 + 1))
  const documents = [
    { id: 'd1', knowledgeBaseId: 'kb', title: 'Notes', sourceLocation: notes, checksum: sha('Alpha'), metadata: { size: 5 } },
    { id: 'd2', knowledgeBaseId: 'kb', title: 'Web page', sourceLocation: 'https://example.com/page', checksum: sha('page'), metadata: {} },
    { id: 'd3', knowledgeBaseId: 'kb', title: 'Huge', sourceLocation: huge, metadata: { size: 10 * 1024 * 1024 + 1 } },
    { id: 'd4', knowledgeBaseId: 'kb', title: 'Moved', sourceLocation: join(directory, 'moved.md'), metadata: {} }
  ]
  const knowledge = {
    getDocumentSource: async ({ knowledgeBaseId, documentId }: { knowledgeBaseId: string; documentId: string }) => {
      const document = documents.find(item => item.id === documentId && item.knowledgeBaseId === knowledgeBaseId)
      return document ? { document, source: {} } : undefined
    },
    database: {
      listKnowledgeBases: async () => [{ id: 'kb', name: 'Team KB' }, { id: 'ext', name: 'External' }],
      listDocumentsForSnapshot: async (id: string) => documents.filter(item => item.knowledgeBaseId === id),
      externalStore: { listBindings: async () => [{ knowledgeBaseId: 'ext' }] }
    }
  }
  const filePath = join(directory, 'sharing.json')
  const service = new DeviceSharingService(filePath, 'test', 1000, undefined, undefined, knowledge as never)
  const serverUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  await service.saveSettings({ name: 'Desktop', serverUrl })
  await writeFile(`${filePath}.credentials`, JSON.stringify({ [serverUrl]: 'c'.repeat(64) }))

  expect(await service.listLocalKnowledge()).toEqual({ libraries: [{ id: 'kb', name: 'Team KB' }], selectedLibraryId: 'kb', documents: [
    { id: 'd1', name: 'Notes', filename: 'notes.md', size: 5 },
    { id: 'd3', name: 'Huge', filename: 'huge.pdf', size: 10 * 1024 * 1024 + 1 },
    { id: 'd4', name: 'Moved', filename: 'moved.md' }
  ] })
  expect(await service.shareKnowledgeDocuments({ knowledgeBaseId: 'kb', documentIds: ['d1', 'd2', 'd3', 'd4'] })).toEqual([
    { documentId: 'd1', ok: true, changed: true },
    { documentId: 'd2', ok: false, error: expect.stringContaining('没有本地文件') },
    { documentId: 'd3', ok: false, error: expect.stringContaining('10 MiB') },
    { documentId: 'd4', ok: false, error: expect.stringContaining('不存在') }
  ])
  expect(received).toHaveLength(1)
  const [upload] = received
  expect(upload).toMatchObject({ method: 'PUT', path: '/api/v1/device-sharing/knowledge', type: expect.stringMatching(/^multipart\/form-data; boundary=/) })
  for (const [field, value] of [['key', 'kb:d1'], ['collection', 'Team KB'], ['name', 'Notes']]) expect(upload!.body).toContain(`name="${field}"\r\n\r\n${value}\r\n`)
  expect(upload!.body).toContain('filename="notes.md"')
  expect(upload!.body).toContain('Alpha')

  resources = [resource({}), resource({ id: 'r2', key: 'kb:d1', sha256: sha('Older') }), resource({ id: 'r3', key: 'kb:gone' })]
  expect((await service.listSharedKnowledge()).map(item => [item.id, item.localStatus])).toEqual([['r1', 'current'], ['r2', 'changed'], ['r3', 'missing']])
  await service.unshareKnowledge('r1')
  expect(received.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/v1/device-sharing/knowledge/r1' })

  accountRequired = true
  await expect(service.shareKnowledgeDocuments({ knowledgeBaseId: 'kb', documentIds: ['d1'] })).rejects.toThrow('HTTP 403: 需要成员账号')
  await expect(service.listSharedKnowledge()).rejects.toThrow('HTTP 403')
})

it('lists the operations it can run and runs store tasks through the store services', async () => {
  const context = await setup()
  const { service, heartbeatExtra, requests, remoteTaskHeaders } = context
  await service.registerDevice()
  await service.syncDistribution()
  expect(remoteTaskHeaders.at(-1)).toBe('refresh-model-config,device-diagnostics')

  const store = {
    installSkill: vi.fn(async (appId: string) => `installed ${appId}`),
    installMcp: vi.fn(async () => { throw new Error('此 MCP 已从商店移除') }),
    updateRuntime: vi.fn(async () => 'runtime updated'),
    inventory: vi.fn(async () => ({ skills: Array.from({ length: 400 }, (_, index) => ({ id: `skill-${index}`, version: '1.0.0' })), runtimes: [{ id: 'pi', version: '1.12.0' }] }))
  }
  service.setStoreTasks(store)
  const task = (operation: SharingRemoteTask['operation'], appId?: string): SharingRemoteTask => ({ id: crypto.randomUUID(), batchId: crypto.randomUUID(), name: operation, operation, ...(appId ? { appId } : {}) })
  const tasks = [task('install-skill', 'skill-app'), task('install-mcp', 'mcp-app'), task('update-runtime', 'pi-app'), task('device-diagnostics')]
  heartbeatExtra.tasks = tasks
  requests.length = 0
  await service.syncDistribution()

  expect(remoteTaskHeaders.at(-1)).toBe('refresh-model-config,device-diagnostics,install-skill,install-mcp,update-runtime')
  expect(store.updateRuntime).toHaveBeenCalledWith('pi-app', expect.any(AbortSignal))
  const results = requests.find(request => request.path.endsWith('/task-receipts'))?.body.results as { taskId: string; status: string; result: string }[]
  expect(results.slice(0, 3)).toEqual([
    { taskId: tasks[0]!.id, status: 'completed', result: 'installed skill-app' },
    { taskId: tasks[1]!.id, status: 'failed', result: '此 MCP 已从商店移除' },
    { taskId: tasks[2]!.id, status: 'completed', result: 'runtime updated' }
  ])
  expect(results[3]!.result.length).toBeLessThanOrEqual(4000)
  expect(JSON.parse(results[3]!.result)).toMatchObject({ appVersion: 'test-version', truncated: true, runtimes: [{ id: 'pi', version: '1.12.0' }] })
})

it('splits a full heartbeat of large receipts by encoded bytes without losing tasks', async () => {
  const { service, heartbeatExtra, requests } = await setup()
  await service.registerDevice()
  service.setStoreTasks({
    installSkill: async () => '中文"'.repeat(1500),
    installMcp: vi.fn(), updateRuntime: vi.fn(), inventory: vi.fn()
  })
  const tasks: SharingRemoteTask[] = Array.from({ length: 100 }, () => ({
    id: crypto.randomUUID(), batchId: crypto.randomUUID(), name: 'Skill', operation: 'install-skill', appId: 'app'
  }))
  heartbeatExtra.tasks = tasks
  await service.syncDistribution()
  const receipts = requests.filter(request => request.path.endsWith('/task-receipts'))
  expect(receipts.length).toBeGreaterThan(1)
  for (const receipt of receipts) expect(Buffer.byteLength(JSON.stringify(receipt.body))).toBeLessThanOrEqual(256 * 1024)
  expect(receipts.flatMap(({ body }) => (body.results as { taskId: string }[]).map(result => result.taskId))).toEqual(tasks.map(task => task.id))
})
