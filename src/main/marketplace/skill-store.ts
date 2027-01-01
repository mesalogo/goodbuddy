import { createHash } from 'node:crypto'
import type { SkillStoreInstall } from '../../shared/capability-contracts'
import type { SkillStoreOffer } from '../../shared/marketplace-runtime-contracts'
import { newestVersionsFirst } from '../../shared/semantic-version'
import type { StoreApp, StoreCatalogSource, StoreSkill } from '../device-sharing-service'

const DOWNLOAD_TIMEOUT_MS = 60_000
const REMOVED = '此 Skill 版本已从商店移除，请刷新后重试'

/** Publishers type the platform of a Skill version themselves. */
const platformNames: Record<string, string> = {
  windows: 'win32', win: 'win32', macos: 'darwin', mac: 'darwin', osx: 'darwin'
}
function supportsPlatform(platform: string | undefined, host: string): boolean {
  const name = platform?.trim().toLowerCase() || 'all'
  return name === 'all' || (platformNames[name] ?? name) === host
}

type Candidate = { version: string; app: StoreApp; skill: StoreSkill }

/** Skill versions for this machine, newest first. */
function skillCandidates(apps: readonly StoreApp[], host: string): Candidate[] {
  return newestVersionsFirst(apps.flatMap((app) => app.versions.flatMap(({ version, platform, skill }) =>
    skill && supportsPlatform(platform, host) ? [{ version, app, skill }] : [])))
}

/** The newest version of one store app's Skill for this machine. */
export function newestStoreSkill(app: StoreApp, host: string): { version: string; skill: StoreSkill } | undefined {
  return skillCandidates([app], host)[0]
}

/** The newest version of each Skill; entries that install under the same ID count as one Skill. */
export function skillOffers(apps: readonly StoreApp[], host: string): SkillStoreOffer[] {
  const newest = new Map<string, Candidate>()
  for (const candidate of skillCandidates(apps, host)) {
    if (!newest.has(candidate.skill.skillId)) newest.set(candidate.skill.skillId, candidate)
  }
  return [...newest.values()].map(({ version, app, skill: { skillId, size, dependencies } }) => ({
    skillId,
    name: app.name,
    description: app.description,
    publisher: app.publisher,
    version,
    size,
    requires: dependencies ? [...dependencies.mcpTools, ...dependencies.skills, ...dependencies.runtimes] : []
  }))
}

/** Downloads one Skill version of the catalog and checks it against the published checksum. */
export async function downloadStoreSkill(
  { serverUrl, headers, apps }: StoreCatalogSource,
  { skillId, version }: SkillStoreInstall,
  host: string = process.platform,
  signal?: AbortSignal
): Promise<{ skillId: string; name: string; version: string; sha512: string; bytes: Uint8Array }> {
  const candidate = skillCandidates(apps, host)
    .find((item) => item.version === version && item.skill.skillId === skillId)
  if (!candidate) throw new Error(REMOVED)
  const { app: { name }, skill } = candidate
  const response = await fetch(`${serverUrl}${skill.url}`, {
    headers, redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]) : AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    if (response.status === 404) throw new Error(REMOVED)
    throw new Error(`Skill 下载失败：HTTP ${response.status}`)
  }
  const chunks: Uint8Array[] = []
  let received = 0
  for await (const chunk of response.body) {
    received += chunk.byteLength
    // Leaving the loop cancels the download.
    if (received > skill.size) break
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  if (received !== skill.size || `sha512-${createHash('sha512').update(bytes).digest('base64')}` !== skill.sha512) {
    throw new Error('下载的 Skill 校验失败，请刷新后重试')
  }
  return { skillId, name, version, sha512: skill.sha512, bytes }
}
