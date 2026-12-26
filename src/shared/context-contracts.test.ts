import { describe, expect, it } from 'vitest'
import {
  contextImportFilesSchema,
  maximumPastedImageBytes,
  pastedImageInputSchema
} from './contracts'

describe('context contracts', () => {
  it('validates file batches without accepting empty paths or capping the file count', () => {
    expect(contextImportFilesSchema.parse({ paths: ['C:\\notes.txt', '/tmp/report.pdf'] }).paths).toHaveLength(2)
    expect(contextImportFilesSchema.parse({ paths: Array(20).fill('/tmp/notes.txt') }).paths).toHaveLength(20)
    for (const paths of [[], [''], [42]]) {
      expect(contextImportFilesSchema.safeParse({ paths }).success).toBe(false)
    }
    expect(contextImportFilesSchema.safeParse({ paths: ['/tmp/a.txt'], extra: true }).success).toBe(false)
  })
  it('accepts bounded pasted image bytes in supported formats', () => {
    expect(
      pastedImageInputSchema.safeParse({
        data: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
        mimeType: 'image/png'
      }).success
    ).toBe(true)
  })

  it('rejects empty, oversized, and unsupported pasted images', () => {
    expect(
      pastedImageInputSchema.safeParse({
        data: new Uint8Array(),
        mimeType: 'image/png'
      }).success
    ).toBe(false)
    expect(
      pastedImageInputSchema.safeParse({
        // Reports the size without allocating the full limit.
        data: Object.defineProperty(new Uint8Array(1), 'byteLength', { value: maximumPastedImageBytes + 1 }),
        mimeType: 'image/png'
      }).success
    ).toBe(false)
    expect(
      pastedImageInputSchema.safeParse({
        data: Uint8Array.from([1]),
        mimeType: 'image/gif'
      }).success
    ).toBe(false)
  })
})
