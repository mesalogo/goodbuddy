// @vitest-environment node
import { createHash } from 'node:crypto'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import type { StoreApp, StoreSkill } from '../device-sharing-service'
import { downloadStoreSkill, skillOffers } from './skill-store'

const bytes = Buffer.from('skill package')
const skill = (skillId: string, overrides: Partial<StoreSkill> = {}): StoreSkill => ({
  skillId, size: bytes.length, sha512: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
  url: `/api/v1/device-sharing/store/skills/${skillId}`, ...overrides
})
const app = (name: string, versions: StoreApp['versions']): StoreApp =>
  ({ id: name, name, description: `${name} description`, category: 'skill', publisher: 'Ops', versions })

const closers: (() => void)[] = []
afterEach(() => closers.splice(0).forEach((close) => close()))
async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closers.push(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

it('offers the newest version of each Skill that this computer can use', () => {
  const offers = skillOffers([
    app('Writing', [
      { version: '1.0.0', artifacts: [], skill: skill('writing') },
      { version: '1.10.0', platform: 'All', artifacts: [], skill: skill('writing', { dependencies: { mcpTools: ['browser'], skills: ['review'], runtimes: [] } }) },
      { version: '1.9.0', artifacts: [], skill: skill('writing') },
      { version: '2.0.0', platform: 'macos', artifacts: [], skill: skill('writing') },
      { version: 'latest', artifacts: [], skill: skill('writing') }
    ]),
    app('Writing copy', [{ version: '1.2.0', artifacts: [], skill: skill('writing') }]),
    app('Windows only', [{ version: '1.0.0', platform: 'Windows', artifacts: [], skill: skill('windows') }]),
    app('Server only', [{ version: '1.0.0', platform: 'server', artifacts: [], skill: skill('server') }]),
    app('No package', [{ version: '1.0.0', artifacts: [] }])
  ], 'win32')
  expect(offers).toEqual([
    { skillId: 'writing', name: 'Writing', description: 'Writing description', publisher: 'Ops', version: '1.10.0', size: bytes.length, requires: ['browser', 'review'] },
    expect.objectContaining({ skillId: 'windows', requires: [] })
  ])
})

it('downloads with the device credentials and rejects anything but the published package', async () => {
  const seen: unknown[] = []
  let respond: RequestListener = (_, response) => response.end(bytes)
  const serverUrl = await serve((request, response) => {
    seen.push([request.url, request.headers.authorization])
    respond(request, response)
  })
  const source = { serverUrl, headers: { Authorization: 'Bearer device' }, member: true, apps: [app('Writing', [{ version: '1.0.0', artifacts: [], skill: skill('writing') }])] }
  const input = { skillId: 'writing', version: '1.0.0' }

  const downloaded = await downloadStoreSkill(source, input)
  expect(downloaded).toMatchObject({ ...input, name: 'Writing', sha512: skill('writing').sha512 })
  expect(Buffer.from(downloaded.bytes)).toEqual(bytes)
  expect(seen).toEqual([['/api/v1/device-sharing/store/skills/writing', 'Bearer device']])

  await expect(downloadStoreSkill(source, { ...input, version: '1.0.1' })).rejects.toThrow('已从商店移除')
  expect(seen).toHaveLength(1)
  respond = (_, response) => response.writeHead(404).end()
  await expect(downloadStoreSkill(source, input)).rejects.toThrow('已从商店移除')
  respond = (_, response) => response.writeHead(500).end()
  await expect(downloadStoreSkill(source, input)).rejects.toThrow('HTTP 500')
  respond = (_, response) => response.end(Buffer.alloc(bytes.length))
  await expect(downloadStoreSkill(source, input)).rejects.toThrow('校验失败')
  respond = (_, response) => response.end(Buffer.alloc(1_000_000))
  await expect(downloadStoreSkill(source, input)).rejects.toThrow('校验失败')
  respond = (_, response) => response.writeHead(302, { Location: 'http://127.0.0.1:1/' }).end()
  await expect(downloadStoreSkill(source, input)).rejects.toThrow()
})
