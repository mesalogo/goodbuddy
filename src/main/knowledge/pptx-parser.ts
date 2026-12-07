import { posix } from 'node:path'
import {
  extractDrawingText,
  extractPptxSlideNotes,
  pptxNotesArchivePatterns,
  readOfficeArchive,
  resolvePptxSlidePaths
} from './document-parser'

export type PptxPage = {
  pageNumber: number
  content: string
  /** Speaker notes from the linked notes slide; omitted when empty. */
  notes?: string
  images: Array<{
    name: string
    data: Uint8Array
    mimeType?: 'image/png' | 'image/jpeg' | 'image/webp'
  }>
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\b${name}=["']([^"']*)["']`, 'u').exec(tag)?.[1]
}

function relationships(xml: string, owner: string): Map<string, string> {
  const result = new Map<string, string>()
  for (const tag of xml.match(/<(?:\w+:)?Relationship\b[^>]*>/gu) ?? []) {
    const id = attribute(tag, 'Id')
    const target = attribute(tag, 'Target')
    if (!id || !target || attribute(tag, 'TargetMode') === 'External') {
      continue
    }
    result.set(
      id,
      posix.normalize(
        target.startsWith('/')
          ? target.slice(1)
          : posix.join(posix.dirname(owner), target)
      )
    )
  }
  return result
}

export function extractPptxPages(buffer: Buffer): PptxPage[] {
  const archive = readOfficeArchive(buffer, [
    /^ppt\/presentation\.xml$/,
    /^ppt\/_rels\/presentation\.xml\.rels$/,
    /^ppt\/slides\/[^/]+\.xml$/,
    ...pptxNotesArchivePatterns,
    /^ppt\/media\/[^/]+$/
  ])
  const text = (name: string): string =>
    archive[name] ? Buffer.from(archive[name]).toString('utf8') : ''
  const paths = resolvePptxSlidePaths(archive, true)

  return paths.map((path, index) => {
    const xml = text(path)
    const imageRelationships = relationships(
      text(posix.join(posix.dirname(path), '_rels', `${posix.basename(path)}.rels`)),
      path
    )
    const imagePaths = new Set(
      (xml.match(/<(?:\w+:)?blip\b[^>]*>/gu) ?? [])
        .map((tag) => imageRelationships.get(attribute(tag, 'r:embed') ?? ''))
        .filter((value): value is string => value !== undefined)
    )
    const images: PptxPage['images'] = []
    for (const imagePath of imagePaths) {
      const extension = posix.extname(imagePath).toLowerCase()
      const mimeType = extension === '.png'
        ? 'image/png'
        : extension === '.jpg' || extension === '.jpeg'
          ? 'image/jpeg'
          : extension === '.webp'
            ? 'image/webp'
            : undefined
      const data = archive[imagePath]
      if (!data) {
        throw new Error(`幻灯片 ${index + 1} 的内嵌图片缺失`)
      }
      images.push({ name: posix.basename(imagePath), data, mimeType })
    }
    const notes = extractPptxSlideNotes(archive, path)
    return {
      pageNumber: index + 1,
      content: extractDrawingText(xml),
      ...(notes ? { notes } : {}),
      images
    }
  })
}
