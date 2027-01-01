export const defaultEnvironmentBlacklist = [
  '*_API_KEY', '*_SECRET', '*_TOKEN', '*_PASSWORD', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'
].join('\n')

export function reservedEnvironmentName(name: string): boolean {
  return /^(?:(?:GOODBUDDY|FACTORY|ELECTRON|OPENCODE|CONTINUE|DSH|PI)_|NODE_OPTIONS$|__proto__$)/iu.test(name)
}

export function environmentLines(text: string): { line: number; value: string }[] {
  return text.split(/\r?\n/u).map((raw, index) => ({ line: index + 1, value: raw.trim() }))
    .filter(({ value }) => value && !value.startsWith('#'))
}

export function environmentError(text: string, blacklist = false) {
  for (const { line, value } of environmentLines(text)) {
    if (value.includes('\0') || (blacklist
      ? !/^[\w.*-]+$/u.test(value)
      : !/^[A-Za-z_]\w*=/u.test(value))) return { line, reason: 'invalid' as const }
    if (!blacklist && reservedEnvironmentName(value.slice(0, value.indexOf('=')))) {
      return { line, reason: 'reserved' as const }
    }
  }
  return undefined
}
