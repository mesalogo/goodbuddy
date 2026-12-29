import { app } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type ConversationWindowBounds = { x: number; y: number; width: number; height: number }
type State = Record<string, ConversationWindowBounds>

const fileName = 'conversation-window-state.json'
const maxRemembered = 50
let cache: State | undefined
let loading: Promise<State> | undefined
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function filePath(): string {
  return join(app.getPath('userData'), fileName)
}

async function loadState(): Promise<State> {
  if (cache) return cache
  if (!loading) {
    loading = readFile(filePath(), 'utf8').then(value => {
      const parsed: unknown = JSON.parse(value)
      cache = parsed && typeof parsed === 'object' ? parsed as State : {}
      return cache
    }).catch(() => {
      cache = {}
      return cache
    })
  }
  return loading
}

export async function loadConversationWindowBounds(key: string): Promise<ConversationWindowBounds | undefined> {
  const value = (await loadState())[key]
  if (!value || ![value.x, value.y, value.width, value.height].every(Number.isFinite)) return undefined
  return value
}

let writing = Promise.resolve()

/** Writes the places that still wait for their delay, before the app exits. */
export async function flushConversationWindowBounds(): Promise<void> {
  if (timers.size > 0) {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
    flush()
  }
  await writing
}

/** One write at a time, because all of them use the same temporary file. */
function flush(): void {
  writing = writing.then(write)
}

async function write(): Promise<void> {
  const target = filePath()
  const temporary = `${target}.tmp`
  try {
    await mkdir(app.getPath('userData'), { recursive: true })
    await writeFile(temporary, JSON.stringify(cache ?? {}), { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, target)
  } catch {
    // Window preferences are best effort and must not affect window lifecycle.
  }
}

export function saveConversationWindowBounds(key: string, bounds: ConversationWindowBounds): void {
  // Last moved last, so the windows not used for longest are forgotten.
  const others = Object.entries(cache ?? {}).filter(([name]) => name !== key)
  cache = Object.fromEntries([...others, [key, bounds] as const].slice(-maxRemembered))
  const current = timers.get(key)
  if (current) clearTimeout(current)
  timers.set(key, setTimeout(() => {
    timers.delete(key)
    flush()
  }, 250))
}
