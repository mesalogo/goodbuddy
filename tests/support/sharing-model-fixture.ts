import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

/** Isolated real-server distribution setup; secrets are never returned to Renderer. Returns user-supplied custom keys. */
export async function publishSharingModels(directory: string, serverUrl: string, deviceId: string) {
  let cookie = ''
  async function request(path: string, body: unknown, method = 'POST') {
    const response = await fetch(`${serverUrl}/api/v1/${path}`, { method,
      headers: { 'Content-Type': 'application/json', Origin: serverUrl, Cookie: cookie }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) })
    assert.equal(response.ok, true, `${path}: HTTP ${response.status}`)
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
    return await response.json() as { id: string; key: string; detail: string; revision: number }
  }
  await request('auth/setup', { username: 'model-test', password: 'isolated-model-test-password',
    setupToken: await readFile(join(directory, 'server-data/admin-setup-token'), 'utf8') })
  const envFile = process.env.GOODBUDDY_SHARING_MODEL_ENV
  const env = envFile ? parseEnv(await readFile(envFile, 'utf8')) : undefined
  const baseURL = env?.DEEPSEEK_BASE_URL ?? 'http://192.168.0.2:8000/v1'
  const model = env?.DEEPSEEK_MODEL ?? 'test-chat'
  const key = env?.DEEPSEEK_API_KEY
  const keys = new Map<string, string>()
  if (envFile) assert.ok(key, 'DEEPSEEK_API_KEY is required for real validation')
  // The gateway alias must exist for ShareServer to issue a device key; without a real
  // provider the upstream key is a placeholder and no model call is made.
  const upstream = await request('gateway/upstreams', { name: 'Distribution validation', baseUrl: baseURL, protocol: 'openai-chat-completions', authentication: 'api-key', credentialAction: 'replace', apiKey: key ?? 'placeholder-upstream-key', enabled: true })
  await request('gateway/models', { alias: 'import-test', upstreamId: upstream.id, remoteModel: model, enabled: true })
  // Gateway items use the per-device key ShareServer issues during apply; only the
  // custom item needs the user's own key.
  if (key) keys.set('Custom import', key)
  for (const routeType of ['gateway', 'custom']) {
    const name = routeType === 'gateway' ? 'Gateway import' : 'Custom import'
    const fields = { version: '1', routeType, baseUrl: routeType === 'gateway' ? `${serverUrl}/api/v1/gateway/v1` : baseURL,
      models: routeType === 'gateway' ? 'import-test' : model }
    let draft = await request('console/distribution', { name, detail: 'Isolated model import test', fields })
    for (const status of ['pending', 'approved']) draft = await request(`console/distribution/${draft.id}`, { name, detail: draft.detail, revision: draft.revision, status }, 'PUT')
    await request(`console/versions/${draft.id}/publish`, { revision: draft.revision, channel: 'stable', targets: [{ kind: 'device', id: deviceId }], previousId: null })
  }
  return keys
}

/** Publishes an administrator persona on the gateway model from `publishSharingModels`, granted to one member. */
export async function publishAdminPersona(serverUrl: string, memberId: string, name: string, instructions: string) {
  const login = await fetch(`${serverUrl}/api/v1/auth/login`, { method: 'POST', headers: { Origin: serverUrl, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'model-test', password: 'isolated-model-test-password' }) })
  assert.equal(login.ok, true)
  const headers = { Origin: serverUrl, 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie')!.split(';')[0]! }
  const catalog = await fetch(`${serverUrl}/api/v1/personas`, { headers })
  assert.equal(catalog.ok, true)
  const model = (await catalog.json() as { models: { id: string; alias: string }[] }).models.find(item => item.alias === 'import-test')
  assert.ok(model, 'gateway model for the persona')
  const response = await fetch(`${serverUrl}/api/v1/personas`, { method: 'POST', headers, body: JSON.stringify({ name, description: 'Isolated persona mention test', instructions,
    modelId: model.id, sourceIds: [], memberIds: [memberId], groupIds: [], status: 'published' }) })
  assert.equal(response.ok, true, `personas: HTTP ${response.status}`)
  return await response.json() as { id: string; name: string }
}

/** Publishes two Skills and one external knowledge base, served by a local Dify-compatible stub, for one member. */
export async function publishPersonaAbilities(serverUrl: string, memberId: string) {
  const queries: string[] = []
  const provider = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) body += String(chunk)
    assert.equal(request.headers.authorization, 'Bearer isolated-dify-key')
    queries.push((JSON.parse(body) as { query: string }).query)
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({ records: [{ segment: { content: 'Partner support answers within 4 hours.', position: 1, document: { name: 'sla.md' } } }] }))
  })
  await new Promise<void>(done => provider.listen(0, '127.0.0.1', done))
  const login = await fetch(`${serverUrl}/api/v1/auth/login`, { method: 'POST', headers: { Origin: serverUrl, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'model-test', password: 'isolated-model-test-password' }) })
  const headers = { Origin: serverUrl, 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie')!.split(';')[0]! }
  const post = async (path: string, body: unknown) => {
    const response = await fetch(`${serverUrl}/api/v1/${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
    assert.equal(response.ok, true, `${path}: HTTP ${response.status}`)
    return await response.json() as { id: string; app: { id: string }; version: { id: string } }
  }
  for (const [slug, name, content] of [['tone', 'Support tone', 'Stay polite.'], ['terms', 'Product terms', 'Say partner, not vendor.']]) {
    const { app, version } = await post('app-market/skills', { slug, name, content })
    await post(`app-market/apps/${app.id}/publish`, { versionId: version.id })
    await post(`app-market/apps/${app.id}/assign`, { versionId: version.id, targetType: 'member', targetId: memberId })
  }
  const connection = await post('external-knowledge/connections', { name: 'Dify stub', provider: 'dify', baseUrl: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`, apiKey: 'isolated-dify-key' })
  await post('external-knowledge/bases', { connectionId: connection.id, remoteId: 'sla', name: 'Partner wiki', memberIds: [memberId] })
  return { queries, close: () => new Promise<void>(done => { provider.closeAllConnections(); provider.close(() => done()) }) }
}

export async function prepareAccountRegistration(serverUrl: string) {
  const login = await fetch(`${serverUrl}/api/v1/auth/login`, { method: 'POST', headers: { Origin: serverUrl, 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'model-test', password: 'isolated-model-test-password' }) })
  assert.equal(login.ok, true)
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!
  const headers = { Origin: serverUrl, 'Content-Type': 'application/json', Cookie: cookie }
  const username = 'registration-member', password = 'isolated-registration-password'
  const memberResponse = await fetch(`${serverUrl}/api/v1/organization/members`, { method: 'POST', headers, body: JSON.stringify({ username, password, displayName: 'Registration member', email: '', role: 'member' }) })
  assert.equal(memberResponse.ok, true)
  const member = await memberResponse.json() as { id: string }
  const policy = await fetch(`${serverUrl}/api/v1/sharing/registration`, { method: 'PUT', headers, body: JSON.stringify({ authenticationModes: ['account'] }) })
  assert.equal(policy.ok, true)
  return { username, password, memberId: member.id, async ownedDeviceIds(): Promise<string[]> {
    const response = await fetch(`${serverUrl}/api/v1/organization`, { headers })
    assert.equal(response.ok, true)
    const data = await response.json() as { members: { id: string; deviceIds: string[] }[] }
    return data.members.find(item => item.id === member.id)!.deviceIds
  } }
}
