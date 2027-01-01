import { defaultEnvironmentBlacklist, environmentLines, reservedEnvironmentName } from '../../shared/tool-environment-rules'
import type { LocalToolEnvironmentSettings } from '../../shared/local-tool-environment-contracts'

// Match literal segments in order without compiling user input as a regex.
function matches(name: string, parts: string[]): boolean {
  if (parts.length === 1) return name === parts[0]
  const start = parts[0] ?? ''
  if (!name.startsWith(start)) return false
  let offset = start.length
  for (let i = 1; i < parts.length - 1; i++) {
    const part = parts[i]!
    const index = name.indexOf(part, offset)
    if (index < 0) return false
    offset = index + part.length
  }
  const end = parts.at(-1) ?? ''
  return offset + end.length <= name.length && name.endsWith(end)
}

export function prepareUserEnvironment(source: NodeJS.ProcessEnv, settings: LocalToolEnvironmentSettings, platform: NodeJS.Platform) {
  const rules = environmentLines(settings.environmentBlacklist ?? defaultEnvironmentBlacklist)
    .map(({ value }) => value.toUpperCase().split('*'))
  const env = new Map<string, string>()
  const key = (name: string) => platform === 'win32' ? name.toUpperCase() : name
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined || reservedEnvironmentName(name) || rules.some(rule => matches(name.toUpperCase(), rule))) continue
    env.set(key(name), value)
  }
  for (const { value, line } of environmentLines(settings.environmentVariables ?? '')) {
    const split = value.indexOf('=')
    const name = value.slice(0, split)
    if (reservedEnvironmentName(name)) continue
    let length = 0
    const expanded = value.slice(split + 1).replace(/\$\{(\w+)\}/gu, (_, ref: string) => {
      const replacement = env.get(key(ref)) ?? ''
      length += replacement.length
      if (length > 131072) throw new Error(`Environment expansion too large (line ${line})`)
      return replacement
    })
    env.set(key(name), expanded)
  }
  return Object.fromEntries(env)
}
