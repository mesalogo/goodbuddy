import { createHash, randomUUID } from 'node:crypto'
import fs, { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { magicNoteAssetReference, parseMagicNoteAssetReference, type MagicNoteContent } from '../../shared/magic-notes-contracts'
import { magicNoteDraftKeySchema, magicNoteDraftSchema, type MagicNoteLocalDraft } from '../../shared/magic-note-drafts'
import { copyNoteValue, mapNoteMedia as mapMediaFields } from '../../shared/magic-note-media'

export type MagicNoteStoredEntry = {
  id: string
  noteId: string
  revision: number
  updatedAt: string
  content: MagicNoteContent
}

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'video/mp4': 'mp4',
  'video/webm': 'webm', 'video/ogg': 'ogv', 'video/quicktime': 'mov'
}

function canvasAssetOwners(content: MagicNoteContent): ReadonlySet<unknown> {
  return new Set<unknown>(content.version === 2 ? content.assets : [])
}

export class MagicNoteStorage {
  readonly rootPath: string

  constructor(databasePath: string) {
    this.rootPath = databasePath === ':memory:'
      ? join(tmpdir(), `goodbuddy-memory-notes-${randomUUID()}`)
      : join(dirname(databasePath), 'notes')
  }

  private atomicWrite(path: string, value: string | Buffer): void {
    mkdirSync(dirname(path), { recursive: true })
    const temporary = `${path}.${randomUUID()}.tmp`
    try {
      writeFileSync(temporary, value)
      fs.renameSync(temporary, path)
    } finally {
      fs.rmSync(temporary, { force: true })
    }
  }

  private entryPath(noteId: string, entryId: string): string {
    return join(this.rootPath, noteId, 'entries', `${entryId}.json`)
  }

  readDraft(key: string): MagicNoteLocalDraft | null {
    const path = join(this.rootPath, 'drafts', `${magicNoteDraftKeySchema.parse(key)}.json`)
    if (!existsSync(path)) return null
    return magicNoteDraftSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
  }

  writeDraft(key: string, draft: MagicNoteLocalDraft | null): void {
    const path = join(this.rootPath, 'drafts', `${magicNoteDraftKeySchema.parse(key)}.json`)
    if (draft === null) fs.rmSync(path, { force: true })
    else this.atomicWrite(path, JSON.stringify(magicNoteDraftSchema.parse(draft)))
  }

  inspect(noteId: string, entryId: string): { revision: number; referencedAssets?: Set<string> } {
    const entry = JSON.parse(readFileSync(this.entryPath(noteId, entryId), 'utf8')) as MagicNoteStoredEntry
    const referencedAssets = new Set<string>()
    try {
      mapMediaFields(entry.content, (value) => {
        if (value && typeof value === 'object' && '$asset' in value) referencedAssets.add(String(value.$asset))
        return value
      })
    } catch {
      // Let reconciliation retry failed media inspection through its deferred-cleanup path.
      return { revision: entry.revision }
    }
    return { revision: entry.revision, referencedAssets }
  }

  write(entry: MagicNoteStoredEntry, previousContent?: MagicNoteContent): void {
    const notePath = join(this.rootPath, entry.noteId)
    const stored = copyNoteValue(entry)
    const existingMedia = new Map<string, unknown>()
    if (previousContent) {
      const previous = JSON.parse(readFileSync(this.entryPath(entry.noteId, entry.id), 'utf8')) as MagicNoteStoredEntry
      const references: unknown[] = []
      mapMediaFields(previous.content, value => { references.push(value); return value })
      let index = 0
      mapMediaFields(previousContent, value => {
        const reference = references[index++]
        if (typeof value === 'string' && reference && typeof reference === 'object' && '$asset' in reference) existingMedia.set(value, reference)
        return value
      })
    }
    const canvasAssets = canvasAssetOwners(stored.content)
    mapMediaFields(stored.content, (value, owner) => {
      if (typeof value !== 'string') return value
      const reference = parseMagicNoteAssetReference(value)
      // The same text outside canvas assets is user content, not a reference.
      if (reference && !canvasAssets.has(owner)) return value
      // A reference the previous version already held stays editable even if its file is gone.
      if (existingMedia.has(value)) return existingMedia.get(value)
      if (reference) {
        if (reference.noteId !== entry.noteId) throw new Error('PDF 属于另一篇笔记，请重新导入')
        if (!existsSync(join(notePath, 'assets', reference.fileName))) throw new Error('引用的 PDF 文件不存在，请重新导入')
        return { $asset: `assets/${reference.fileName}`, mimeType: 'application/pdf' }
      }
      const match = /^data:([^;]+);base64,([A-Za-z0-9+/]*={0,2})$/.exec(value)
      if (!match) return value
      const mimeType = match[1]!
      const bytes = Buffer.from(match[2]!, 'base64')
      const originalName = typeof owner?.name === 'string' ? owner.name : ''
      const originalExtension = /\.([a-z0-9]{1,16})$/i.exec(originalName)?.[1]?.toLowerCase()
      const extension = extensions[mimeType] ?? originalExtension
      const name = `${createHash('sha256').update(bytes).digest('hex')}${extension ? `.${extension}` : ''}`
      const path = join(notePath, 'assets', name)
      if (!existsSync(path)) this.atomicWrite(path, bytes)
      return { $asset: `assets/${name}`, mimeType }
    })
    this.atomicWrite(this.entryPath(entry.noteId, entry.id), JSON.stringify(stored))
  }

  /** Canvas PDFs come back as references unless the caller needs the complete bytes. */
  read(noteId: string, entryId: string, pdfs: 'reference' | 'inline' = 'reference'): MagicNoteStoredEntry {
    const entry = JSON.parse(readFileSync(this.entryPath(noteId, entryId), 'utf8')) as MagicNoteStoredEntry
    const canvasAssets = canvasAssetOwners(entry.content)
    mapMediaFields(entry.content, (value, owner) => {
      if (!value || typeof value !== 'object' || !('$asset' in value)) return value
      const reference = value as { $asset: string; mimeType: string }
      if (!/^assets\/[a-f0-9]{64}(?:\.[a-z0-9]+)?$/.test(reference.$asset)) throw new Error('Invalid note asset reference')
      if (pdfs === 'reference' && reference.mimeType === 'application/pdf' && canvasAssets.has(owner)) {
        const light = magicNoteAssetReference(noteId, reference.$asset.slice('assets/'.length))
        if (light) return light
      }
      return `data:${reference.mimeType};base64,${readFileSync(join(this.rootPath, noteId, reference.$asset)).toString('base64')}`
    })
    if (entry.id !== entryId || entry.noteId !== noteId) throw new Error('Note entry identity mismatch')
    return entry
  }

  readAsset(reference: string): Uint8Array {
    const path = this.assetPath(reference)
    if (!existsSync(path)) throw new Error('PDF 文件不存在，请重新导入')
    // A plain copy: a pooled Buffer would send its whole backing store between processes.
    return new Uint8Array(readFileSync(path))
  }

  assetBytes(reference: string): number {
    return fs.statSync(this.assetPath(reference), { throwIfNoEntry: false })?.size ?? 0
  }

  private assetPath(reference: string): string {
    const parsed = parseMagicNoteAssetReference(reference)
    if (!parsed) throw new Error('PDF 引用无效')
    return join(this.rootPath, parsed.noteId, 'assets', parsed.fileName)
  }

  /**
   * Drafts written before references hold whole PDFs. Replaces those the previous
   * version already stores, so unchanged content still compares equal.
   */
  referenceSavedPdfs(noteId: string, content: MagicNoteContent, previous: MagicNoteContent): MagicNoteContent {
    if (content.version !== 2 || previous.version !== 2) return content
    const saved = new Set(previous.assets.map(asset => asset.dataUrl))
    let changed = false
    const assets = content.assets.map(asset => {
      if (asset.mimeType !== 'application/pdf' || parseMagicNoteAssetReference(asset.dataUrl)) return asset
      const bytes = Buffer.from(asset.dataUrl.slice(asset.dataUrl.indexOf(',') + 1), 'base64')
      const reference = magicNoteAssetReference(noteId, `${createHash('sha256').update(bytes).digest('hex')}.pdf`)
      // Keep the bytes when the file is missing, so saving restores it.
      if (!reference || !saved.has(reference) || !existsSync(this.assetPath(reference))) return asset
      changed = true
      return { ...asset, dataUrl: reference }
    })
    return changed ? { ...content, assets } : content
  }

  /** PDFs that unsaved drafts still point at; a draft may be their only remaining user. */
  private draftReferences(noteId: string, fileNames: string[]): Set<string> {
    const draftsPath = join(this.rootPath, 'drafts')
    const found = new Set<string>()
    if (!fileNames.length || !existsSync(draftsPath)) return found
    for (const name of readdirSync(draftsPath)) {
      if (!name.endsWith('.json')) continue
      const text = readFileSync(join(draftsPath, name), 'utf8')
      for (const fileName of fileNames) {
        if (text.includes(`goodbuddy-asset:${noteId}/${fileName}`)) found.add(fileName)
      }
    }
    return found
  }

  reconcile(noteId: string, entryIds: string[], inspectedAssets?: ReadonlySet<string>): void {
    const notePath = join(this.rootPath, noteId)
    const entriesPath = join(notePath, 'entries')
    const retained = new Set(entryIds.map((id) => `${id}.json`))
    const referenced = new Set<string>()
    // Repair can supply references only after inspecting every retained body.
    // Otherwise read them all before deleting anything, including shared assets.
    if (!inspectedAssets) {
      for (const name of retained) {
        const entry = JSON.parse(readFileSync(join(entriesPath, name), 'utf8')) as MagicNoteStoredEntry
        mapMediaFields(entry.content, (value) => {
          if (value && typeof value === 'object' && '$asset' in value) referenced.add(String(value.$asset))
          return value
        })
      }
    }
    this.atomicWrite(join(notePath, 'note.json'), JSON.stringify({ id: noteId, entries: entryIds }))
    if (existsSync(entriesPath)) {
      for (const name of readdirSync(entriesPath)) {
        if (!retained.has(name)) {
          fs.rmSync(join(entriesPath, name), { force: true })
          this.removeDrafts(`panel-${name.replace(/\.json$/, '')}`)
        }
      }
    }
    const assetsPath = join(notePath, 'assets')
    if (existsSync(assetsPath)) {
      const unused = readdirSync(assetsPath).filter(name => !(inspectedAssets ?? referenced).has(`assets/${name}`))
      const drafted = this.draftReferences(noteId, unused.filter(name => name.endsWith('.pdf')))
      for (const name of unused) {
        if (!drafted.has(name)) fs.rmSync(join(assetsPath, name), { force: true })
      }
    }
  }

  /** Best-effort removal of unsaved drafts whose owner no longer exists. */
  private removeDrafts(...keys: string[]): void {
    for (const key of keys) {
      if (magicNoteDraftKeySchema.safeParse(key).success) fs.rmSync(join(this.rootPath, 'drafts', `${key}.json`), { force: true })
    }
  }

  deleteNote(noteId: string): void {
    const entriesPath = join(this.rootPath, noteId, 'entries')
    const entryNames = existsSync(entriesPath) ? readdirSync(entriesPath) : []
    this.removeDrafts(`workspace-${noteId}`, `panel-${noteId}`, ...entryNames.map(name => `panel-${name.replace(/\.json$/, '')}`))
    fs.rmSync(join(this.rootPath, noteId), { recursive: true, force: true })
  }

  reconcileNotes(noteIds: Set<string>): void {
    if (!existsSync(this.rootPath)) return
    for (const name of readdirSync(this.rootPath)) {
      if (/^[a-f0-9-]{36}$/.test(name) && !noteIds.has(name)) this.deleteNote(name)
    }
  }

  clear(): void {
    fs.rmSync(this.rootPath, { recursive: true, force: true })
  }
}
