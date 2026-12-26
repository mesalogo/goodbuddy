import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { findPdfAsset, readPdfAsset } from './pdf-asset'

const bytes = Buffer.from('%PDF-1.7 book')
const dataUrl = `data:application/pdf;base64,${bytes.toString('base64')}`
const reference = `goodbuddy-asset:00000000-0000-4000-8000-000000000001/${createHash('sha256').update(bytes).digest('hex')}.pdf`
const file = { arrayBuffer: async () => new Uint8Array(bytes).buffer } as Blob
const asset = (url: string) => ({ id: 'book', name: 'book.pdf', mimeType: 'application/pdf' as const, dataUrl: url })

function stubAssets(getAsset: () => Promise<Uint8Array>): ReturnType<typeof vi.fn> {
  const read = vi.fn(getAsset)
  vi.stubGlobal('goodbuddy', { magicNotes: { getAsset: read } })
  return read
}
afterEach(() => vi.unstubAllGlobals())

it('decodes unsaved PDFs in place and reads saved ones on demand', async () => {
  const read = stubAssets(async () => new Uint8Array([1, 2, 3]))
  expect(Buffer.from(await readPdfAsset([asset(dataUrl)], 'book'))).toEqual(bytes)
  expect(read).not.toHaveBeenCalled()
  expect(await readPdfAsset([asset(reference)], 'book')).toEqual(new Uint8Array([1, 2, 3]))
  expect(read).toHaveBeenCalledExactlyOnceWith(reference)
  await expect(readPdfAsset([], 'book')).rejects.toThrow()
})

it('shares one copy when the same book is imported again', async () => {
  stubAssets(async () => new Uint8Array(bytes))
  const inline = asset(dataUrl)
  expect(await findPdfAsset([inline], file, dataUrl)).toBe(inline)
  const saved = asset(reference)
  expect(await findPdfAsset([saved], file, dataUrl)).toBe(saved)
  expect(saved.dataUrl).toBe(reference)
  const other = { arrayBuffer: async () => new Uint8Array([9]).buffer } as Blob
  expect(await findPdfAsset([saved], other, 'data:application/pdf;base64,CQ==')).toBeUndefined()
})

it('repairs a saved book whose file is missing when it is imported again', async () => {
  stubAssets(async () => { throw new Error('missing') })
  const saved = asset(reference)
  expect(await findPdfAsset([saved], file, dataUrl)).toBe(saved)
  expect(saved.dataUrl).toBe(dataUrl)
})
