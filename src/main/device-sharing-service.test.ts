// @vitest-environment node
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { DeviceSharingService, managedModelProfileId } from './device-sharing-service'
import type { SharingDevice, SharingModelDistribution, SharingPublication } from '../shared/device-sharing-contracts'
import { RuntimeSettingsStore } from './runtime-settings-store'

const cleanup: (() => Promise<unknown>)[] = []
const cipher = { isAvailable: () => true, encrypt: (value: string) => Buffer.from(value).reverse(), decrypt: (value: Buffer) => Buffer.from(value).reverse().toString('utf8') }
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })
async function setup(timeout = 1000) {
  const directory = await mkdtemp(join(tmpdir(), 'goodbuddy-sharing-'))
  cleanup.push(() => rm(directory, { recursive: true, force: true }))
  const devices: SharingDevice[] = []
  const publications: SharingPublication[] = []
  const models: SharingModelDistribution = { revision: 'r1', gatewayKeyActive: true, items: [] }
  const heartbeatExtra: { checkIntervalSeconds?: number } = {}
  const requests: { path: string; method: string; body: Record<string, unknown> }[] = []
  const pathFailures = new Map<string, number>()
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
    requests.push({ path, method: request.method!, body })
    let value: unknown
    const failed = [...pathFailures].find(([suffix]) => path.endsWith(suffix))
    if (failed) { response.writeHead(failed[1], { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: 'TEST', message: 'test failure' })); return }
    if (path.endsWith('/heartbeat')) value = { configRevision: models.revision, gatewayKeyActive: models.gatewayKeyActive, at: '2026-12-01T00:00:00.000Z', ...heartbeatExtra }
    else if (path.endsWith('/gateway-key')) {
      if (!models.items.some(item => item.routeType === 'gateway')) { response.writeHead(409, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code: 'NO_GATEWAY_CONFIG' })); return }
      models.gatewayKeyActive = true
      value = { key: `device-key-${++issuedKeys}`, keyId: crypto.randomUUID(), modelIds: ['alias'] }
      response.statusCode = 201
    } else if (path.endsWith('/receipts')) { response.writeHead(204).end(); return }
    else if (path.endsWith('/devices/register')) {
      value = { ...body, registrationStatus: 'approved', registeredAt: '2026-10-01', updatedAt: '2026-10-01' }
      devices.splice(0, devices.length, value as SharingDevice)
    } else if (path.endsWith('/status')) value = devices[0]
    else if (path.endsWith('/devices')) value = { devices }
    else if (path.endsWith('/model-configs')) value = models
    else if (request.method === 'GET') value = { publications }
    else if (path.endsWith('/revoke')) {
      const entry = publications.find(item => path.includes(item.id))!
      entry.status = 'revoked'; value = entry
    } else {
      value = { ...body, status: 'published', createdAt: '2026-10-01', updatedAt: '2026-10-01' }
      publications.push(value as SharingPublication)
    }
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
  return { service, file, modelsFile, url, requests, publications, devices, models, heartbeatExtra, modelSettings, authorizations, changes,
    restart: () => new DeviceSharingService(file, 'restarted', timeout, modelSettings),
    failPath: (suffix: string, code = 0) => { if (code) pathFailures.set(suffix, code); else pathFailures.delete(suffix) },
    fail: (code: number) => { failure = code }, stall: () => { stall = true } }
}

function item(routeType: 'gateway' | 'custom', id: string = routeType, overrides: Partial<SharingModelDistribution['items'][number]> = {}): SharingModelDistribution['items'][number] {
  return { id, releaseId: `${id}-release`, name: `${routeType} config`, version: '1', model: 'chat', baseURL: `http://192.168.0.2/${routeType}/v1`,
    protocol: 'openai-chat-completions', routeType, authentication: 'client-supplied-api-key', ...overrides }
}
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

it('uses the exact HTTP contract for registration, catalog, both publication kinds and own-device revocation', async () => {
  const { service, requests, publications } = await setup()
  const device = await service.registerDevice()
  expect(requests[0]).toEqual({ path: '/api/v1/device-sharing/devices/register', method: 'POST', body: {
    id: device.id, name: 'Desktop', platform: process.platform, appVersion: 'test-version'
  } })
  const draft = { name: 'Knowledge', description: 'Metadata only', kind: 'knowledge', sourceMode: 'server', permissions: { search: true, read: false, download: true } }
  const publication = await service.publish(draft)
  expect(publication).toMatchObject({ ...draft, deviceId: device.id, status: 'published' })
  expect(await service.getCatalog()).toEqual({ devices: [device], publications: [publication], registrationStatus: 'approved' })
  expect(await service.publish({ ...draft, kind: 'capability', sourceMode: 'device' })).toMatchObject({ permissions: { search: false, read: false, download: false } })
  publications.push({ ...publication, id: 'other-publication', deviceId: 'other-device' })
  await expect(service.revoke('other-publication')).rejects.toThrow('does not belong')
  expect(requests.some(item => item.path.includes('other-publication/revoke'))).toBe(false)
  expect(await service.revoke(publication.id)).toMatchObject({ status: 'revoked' })
  expect(requests.at(-2)?.path).toBe(`/api/v1/device-sharing/publications?deviceId=${device.id}`)
  expect(requests.at(-1)).toMatchObject({ path: `/api/v1/device-sharing/publications/${publication.id}/revoke`, method: 'POST', body: {} })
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
    expect(await service.getCatalog()).toEqual({ devices: [], publications: [], registrationStatus: status })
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
