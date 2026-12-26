import { parseMagicNoteAssetReference } from '../../../shared/magic-notes-contracts'
import i18n from '../i18n'
import type { MagicNoteCanvasContent } from './model'

type CanvasAsset = MagicNoteCanvasContent['assets'][number]

/** Bytes of a canvas PDF: saved books are read from disk on demand, unsaved ones are still inline. */
export async function readPdfAsset(assets: readonly CanvasAsset[], assetId: string): Promise<Uint8Array> {
  const asset = assets.find((candidate) => candidate.id === assetId)
  if (!asset) throw new Error(i18n.t('magicNotes:canvas.pdfAssetUnavailable'))
  if (parseMagicNoteAssetReference(asset.dataUrl)) return window.goodbuddy.magicNotes.getAsset(asset.dataUrl)
  const binary = atob(asset.dataUrl.slice(asset.dataUrl.indexOf(',') + 1))
  // A plain loop: Uint8Array.from with a callback takes seconds for a large book.
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Finds the asset that already holds this file, so importing a book twice shares one copy. */
export async function findPdfAsset(assets: readonly CanvasAsset[], file: Blob, dataUrl: string): Promise<CanvasAsset | undefined> {
  const inline = assets.find((candidate) => candidate.dataUrl === dataUrl)
  if (inline || !assets.some((candidate) => parseMagicNoteAssetReference(candidate.dataUrl))) return inline
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()))
  const fileName = `${Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')}.pdf`
  const saved = assets.find((candidate) => parseMagicNoteAssetReference(candidate.dataUrl)?.fileName === fileName)
  if (!saved) return undefined
  // Importing the same book again repairs a saved copy whose file went missing.
  try { await window.goodbuddy.magicNotes.getAsset(saved.dataUrl) } catch { saved.dataUrl = dataUrl }
  return saved
}
