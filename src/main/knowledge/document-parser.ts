import { loadHtmlToText } from '../document-extracted-text'
import { unzipSync } from 'fflate'
import { extname, posix } from 'node:path'
import type { ParsedDocumentImage } from '../http-document-ocr'
import type {
  KnowledgeChunkingSettings,
  KnowledgeChunkRole
} from '../../shared/knowledge-contracts'
import {
  type DocumentParsingSettings,
  maximumDocumentExtractedCharacters,
  maximumPdfPageCount
} from '../../shared/document-parsing-contracts'

export type ParsedSection = {
  locator: string
  content: string
  method?: 'native' | 'ocr' | 'converted' | 'vision'
  confidence?: number
  pageNumber?: number
  sourcePages?: number[]
  headingPath?: string[]
  blockKind?: DocumentBlockKind
}

export type ParsedDocument = {
  parsingSettings?: DocumentParsingSettings
  parsingDurationMs?: number
  title: string
  sourceFormat: string
  content: string
  sections: ParsedSection[]
  warnings: string[]
  pageCount?: number
  images?: ParsedDocumentImage[]
  missingImages?: Array<{ pageNumber: number; key: string; reason: string }>
  restructure?: { changed: boolean; sourcePages: number[] }
}

export type DocumentChunk = {
  position: number
  locator: string
  content: string
  heading?: string
  pageNumber?: number
  headingPath?: string[]
  blockKind?: DocumentBlockKind
  role?: KnowledgeChunkRole
  parentPosition?: number
}

export type DocumentBlockKind = 'text' | 'table' | 'slide'

const maximumDocumentBytes = 20 * 1024 * 1024
const maximumHeadingCharacters = 512
const maximumHeadingDepth = 6
export const maximumDocumentChunks = 10_000
const maximumDocumentSections = 10_000
export const maximumChunkContextPrefixCharacters = 512
const textExtensions = new Set([
  '.c',
  '.cc',
  '.conf',
  '.cpp',
  '.cs',
  '.css',
  '.csv',
  '.go',
  '.h',
  '.hpp',
  '.ini',
  '.java',
  '.js',
  '.json',
  '.jsx',
  '.kt',
  '.log',
  '.md',
  '.mjs',
  '.php',
  '.ps1',
  '.py',
  '.rb',
  '.rs',
  '.scss',
  '.sh',
  '.sql',
  '.svg',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
  '.yaml',
  '.yml'
])

function decodeXmlEntities(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&#x([\da-f]+);/gi, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 16))
    )
}

export function extractXmlText(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<\/(?:w:p|a:p|row)>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function decodeText(buffer: Buffer): string {
  let content: string
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch (error) {
    throw new Error('文件不是受支持的 UTF-8 文本', { cause: error })
  }
  const nullCount = [...content.slice(0, 8_192)].filter(
    (character) => character.charCodeAt(0) === 0
  ).length
  if (nullCount > 2) {
    throw new Error('文件不是受支持的 UTF-8 文本')
  }
  return content
}

type DocxBlock = { kind: 'paragraph' | 'table'; text: string }

// Matches comments, processing instructions, CDATA and element tags.
// Attribute values are matched as quoted strings so a literal ">" inside
// an attribute cannot end the tag early.
const xmlTokenPattern =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g

function normalizeDocxParagraph(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, (run) => (run.includes('\t') ? '\t' : ' ')).trim())
    .filter(Boolean)
    .join('\n')
}

function normalizeDocxTable(text: string): string {
  return text
    .split('\n')
    .map((row) =>
      row
        .split('\t')
        .map((cell) => cell.replace(/\s+/g, ' ').trim())
        .join('\t')
        .trimEnd()
    )
    .filter((row) => row.trim().length > 0)
    .join('\n')
}

/**
 * Splits WordprocessingML into top-level paragraphs and tables with a
 * depth-aware tag scanner. Only run text (w:t, w:tab, w:br, w:cr) is
 * emitted, so drawing coordinates and field instructions never leak into
 * the content. Paragraphs nested in text boxes stay inside their anchor
 * paragraph, and mc:Fallback duplicates of text boxes are skipped.
 */
type DocxNoteKind = 'footnote' | 'endnote'

type DocxScanOptions = {
  /** Returns the marker text inserted where a note is referenced. */
  noteReference?: (kind: DocxNoteKind, id: string) => string
}

function scanDocxBlocks(xml: string, options: DocxScanOptions = {}): DocxBlock[] {
  const blocks: DocxBlock[] = []
  const stack: string[] = []
  let current: { kind: DocxBlock['kind']; depth: number; parts: string[] } | undefined
  let tableDepth = 0
  let fallbackDepth = 0
  let textDepth = 0
  let lastIndex = 0

  const appendText = (raw: string): void => {
    if (current && textDepth > 0 && fallbackDepth === 0 && raw) {
      current.parts.push(decodeXmlEntities(raw))
    }
  }

  xmlTokenPattern.lastIndex = 0
  for (let match = xmlTokenPattern.exec(xml); match; match = xmlTokenPattern.exec(xml)) {
    appendText(xml.slice(lastIndex, match.index))
    lastIndex = xmlTokenPattern.lastIndex
    if (match[1] !== undefined) {
      if (current && textDepth > 0 && fallbackDepth === 0) {
        current.parts.push(match[1])
      }
      continue
    }
    const name = match[3]
    if (!name) {
      continue
    }
    const closing = match[2] === '/'
    const selfClosing = !closing && match[5] === '/'

    if (fallbackDepth > 0) {
      if (name === 'mc:Fallback') {
        if (closing) {
          fallbackDepth -= 1
        } else if (!selfClosing) {
          fallbackDepth += 1
        }
      }
      continue
    }

    if (closing) {
      const openIndex = stack.lastIndexOf(name)
      if (openIndex < 0) {
        continue
      }
      stack.length = openIndex
      if (textDepth > 0) {
        textDepth = stack.filter((item) => item === 'w:t').length
      }
      if (name === 'w:t' || !current) {
        continue
      }
      if (name === 'w:tbl' && tableDepth > 0) {
        tableDepth -= 1
      }
      if (stack.length <= current.depth) {
        const text =
          current.kind === 'table'
            ? normalizeDocxTable(current.parts.join(''))
            : normalizeDocxParagraph(current.parts.join(''))
        blocks.push({ kind: current.kind, text })
        current = undefined
        tableDepth = 0
        continue
      }
      if (current.kind === 'table') {
        if (name === 'w:tc') {
          current.parts.push(tableDepth === 1 ? '\t' : ' ')
        } else if (name === 'w:tr') {
          current.parts.push(tableDepth === 1 ? '\n' : ' ')
        } else if (name === 'w:p') {
          current.parts.push(' ')
        }
      } else if (name === 'w:p') {
        current.parts.push('\n')
      }
      continue
    }

    if (name === 'mc:Fallback') {
      if (!selfClosing) {
        fallbackDepth = 1
      }
      continue
    }

    if (!current && (name === 'w:p' || name === 'w:tbl')) {
      if (selfClosing) {
        if (name === 'w:p') {
          blocks.push({ kind: 'paragraph', text: '' })
        }
        continue
      }
      current = {
        kind: name === 'w:tbl' ? 'table' : 'paragraph',
        depth: stack.length,
        parts: []
      }
      if (name === 'w:tbl') {
        tableDepth = 1
      }
      stack.push(name)
      continue
    }

    if (current) {
      const parent = stack.at(-1)
      if (parent === 'w:r') {
        if (name === 'w:tab' || name === 'w:ptab') {
          current.parts.push('\t')
        } else if (name === 'w:br' || name === 'w:cr') {
          current.parts.push(current.kind === 'table' ? ' ' : '\n')
        } else if (name === 'w:noBreakHyphen') {
          current.parts.push('-')
        } else if (
          options.noteReference &&
          (name === 'w:footnoteReference' || name === 'w:endnoteReference')
        ) {
          const id = readXmlAttribute(match[4] ?? '', 'w:id')
          if (id !== undefined) {
            current.parts.push(
              options.noteReference(
                name === 'w:footnoteReference' ? 'footnote' : 'endnote',
                id
              )
            )
          }
        }
      }
      if (name === 'w:tbl' && !selfClosing) {
        tableDepth += 1
      }
      if (name === 'w:p' && !selfClosing && current.kind === 'paragraph') {
        // Text-box paragraphs start on their own line instead of being
        // glued to the anchor paragraph's text.
        current.parts.push('\n')
      }
    }

    if (selfClosing) {
      continue
    }
    stack.push(name)
    if (name === 'w:t') {
      textDepth += 1
    }
  }
  return blocks
}

function extractDocxSections(
  xml: string,
  options: DocxScanOptions = {}
): ParsedSection[] {
  const blocks = scanDocxBlocks(xml, options)
  if (blocks.length === 0) {
    const content = extractXmlText(xml)
    return content
      ? [{ locator: '正文', content, blockKind: 'text' }]
      : []
  }

  const sections: ParsedSection[] = []
  let paragraphs: string[] = []
  let paragraphStart = 1
  let paragraphEnd = 1
  let paragraphNumber = 0
  let tableNumber = 0
  const flushParagraphs = (): void => {
    if (paragraphs.length === 0) {
      return
    }
    sections.push({
      locator:
        paragraphStart === paragraphEnd
          ? `正文 · 段落 ${paragraphStart}`
          : `正文 · 段落 ${paragraphStart}-${paragraphEnd}`,
      content: paragraphs.join('\n'),
      blockKind: 'text'
    })
    paragraphs = []
  }

  for (const block of blocks) {
    if (block.kind === 'table') {
      flushParagraphs()
      tableNumber += 1
      if (block.text) {
        sections.push({
          locator: `正文 · 表格 ${tableNumber}`,
          content: block.text,
          blockKind: 'table'
        })
      }
      continue
    }
    paragraphNumber += 1
    if (block.text) {
      if (paragraphs.length === 0) {
        paragraphStart = paragraphNumber
      }
      paragraphEnd = paragraphNumber
      paragraphs.push(block.text)
    }
  }
  flushParagraphs()
  return sections
}

/**
 * Concatenates the visible text runs of a SpreadsheetML string item.
 * Rich-text runs are joined without separators, and phonetic guides
 * (<rPh>, used for Japanese furigana) are dropped.
 */
function extractSpreadsheetString(xml: string): string {
  const withoutPhonetics = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
  let text = ''
  for (const match of withoutPhonetics.matchAll(
    /<(?:\w+:)?t\b(?:[^>"'/]|"[^"]*"|'[^']*')*>([\s\S]*?)<\/(?:\w+:)?t>/g
  )) {
    text += decodeXmlEntities(match[1] ?? '')
  }
  return text
}

function extractSharedStrings(xml: string | undefined): string[] {
  if (!xml) {
    return []
  }
  return (xml.match(/<si\b[\s\S]*?<\/si>/g) ?? []).map((item) =>
    extractSpreadsheetString(item)
  )
}

type WorkbookFormats = {
  /** Number format code per cellXfs index (the cell s attribute). */
  cellFormats: Array<string | undefined>
  date1904: boolean
}

const builtinNumberFormats: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'yyyy-mm-dd',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'yyyy-mm-dd h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@'
}

function builtinNumberFormat(id: number): string | undefined {
  const known = builtinNumberFormats[id]
  if (known) {
    return known
  }
  // Locale-dependent East Asian built-ins: 27-31, 36 and 50-58 are dates,
  // 32-35 are times. The exact locale pattern is not stored in the file.
  if ((id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 58)) {
    return 'yyyy-mm-dd'
  }
  if (id >= 32 && id <= 35) {
    return 'h:mm:ss'
  }
  return undefined
}

function readWorkbookFormats(
  stylesData: Uint8Array | undefined,
  workbookData: Uint8Array | undefined
): WorkbookFormats {
  const workbook = workbookData
    ? Buffer.from(workbookData).toString('utf8')
    : ''
  const workbookProperties = /<(?:\w+:)?workbookPr\b[^>]*>/u.exec(workbook)?.[0]
  const date1904Value = workbookProperties
    ? readXmlAttribute(workbookProperties, 'date1904')
    : undefined
  const date1904 = date1904Value === '1' || date1904Value === 'true'
  if (!stylesData) {
    return { cellFormats: [], date1904 }
  }
  const styles = Buffer.from(stylesData).toString('utf8')
  const customFormats = new Map<number, string>()
  for (const tag of styles.match(/<(?:\w+:)?numFmt\b[^>]*>/g) ?? []) {
    const id = Number.parseInt(readXmlAttribute(tag, 'numFmtId') ?? '', 10)
    const code = readXmlAttribute(tag, 'formatCode')
    if (Number.isSafeInteger(id) && code !== undefined) {
      customFormats.set(id, code)
    }
  }
  const cellXfs =
    /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/u.exec(styles)?.[1] ??
    ''
  const cellFormats = (cellXfs.match(/<(?:\w+:)?xf\b[^>]*>/g) ?? []).map(
    (tag) => {
      const id = Number.parseInt(readXmlAttribute(tag, 'numFmtId') ?? '0', 10)
      if (!Number.isSafeInteger(id)) {
        return undefined
      }
      return customFormats.get(id) ?? builtinNumberFormat(id)
    }
  )
  return { cellFormats, date1904 }
}

type FormatToken =
  | { kind: 'literal'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'number'; value: string }
  | { kind: 'elapsed'; value: string }
  | { kind: 'text' }
  | { kind: 'unsupported' }

function splitFormatSections(code: string): string[] {
  const sections: string[] = []
  let current = ''
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index] ?? ''
    if (character === '"') {
      const end = code.indexOf('"', index + 1)
      const stop = end < 0 ? code.length : end
      current += code.slice(index, stop + 1)
      index = stop
    } else if (character === '\\') {
      current += code.slice(index, index + 2)
      index += 1
    } else if (character === ';') {
      sections.push(current)
      current = ''
    } else {
      current += character
    }
  }
  sections.push(current)
  return sections
}

function tokenizeFormatSection(section: string): FormatToken[] {
  const tokens: FormatToken[] = []
  for (let index = 0; index < section.length; index += 1) {
    const character = section[index] ?? ''
    if (character === '"') {
      const end = section.indexOf('"', index + 1)
      const stop = end < 0 ? section.length : end
      tokens.push({ kind: 'literal', value: section.slice(index + 1, stop) })
      index = stop
    } else if (character === '\\') {
      tokens.push({ kind: 'literal', value: section[index + 1] ?? '' })
      index += 1
    } else if (character === '[') {
      const end = section.indexOf(']', index + 1)
      const stop = end < 0 ? section.length : end
      const content = section.slice(index + 1, stop)
      if (content.startsWith('$')) {
        // Currency/locale tag such as [$¥-804] or [$-409].
        const symbol = content.slice(1).split('-')[0] ?? ''
        if (symbol) {
          tokens.push({ kind: 'literal', value: symbol })
        }
      } else if (/^(?:h+|m+|s+)$/iu.test(content)) {
        tokens.push({ kind: 'elapsed', value: content.toLowerCase() })
      }
      index = stop
    } else if (character === '_' || character === '*') {
      // Padding to the width of the next character, or fill repetition.
      index += 1
    } else if (character === '@') {
      tokens.push({ kind: 'text' })
    } else if (/[0#?.,]/u.test(character)) {
      let end = index
      while (end < section.length && /[0#?.,]/u.test(section[end] ?? '')) {
        end += 1
      }
      const run = section.slice(index, end)
      if (/[0#?]/u.test(run)) {
        tokens.push({ kind: 'number', value: run })
      } else {
        tokens.push({ kind: 'literal', value: run })
      }
      index = end - 1
    } else if (/[eE]/u.test(character) && /[+-]/u.test(section[index + 1] ?? '')) {
      tokens.push({ kind: 'unsupported' })
      index += 1
    } else if (/[A-Za-z]/u.test(character)) {
      tokens.push({ kind: 'code', value: character })
    } else {
      tokens.push({ kind: 'literal', value: character })
    }
  }
  return tokens
}

function formatTokenText(
  tokens: readonly FormatToken[],
  kind: 'literal' | 'code'
): string {
  return tokens
    .map((token) => (token.kind === kind ? token.value : ''))
    .join('')
}

function formatGeneralNumber(value: number): string {
  if (Number.isInteger(value) && Math.abs(value) < 1e15) {
    return String(value)
  }
  return String(Number(value.toPrecision(15)))
}

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function formatPlaceholderNumber(value: number, pattern: string): string {
  const [integerPattern = '', fractionPattern = ''] = pattern.split('.')
  const maximumDecimals = (fractionPattern.match(/[0#?]/g) ?? []).length
  const minimumDecimals = (fractionPattern.match(/0/g) ?? []).length
  // Trailing commas scale by 1,000 each (for example #,##0, shows thousands).
  const scale = (/,+$/u.exec(integerPattern)?.[0].length ?? 0) * 3
  const grouped = /[0#?],[0#?]/u.test(integerPattern)
  let fixed = (value / 10 ** scale).toFixed(Math.min(maximumDecimals, 20))
  if (maximumDecimals > minimumDecimals && fixed.includes('.')) {
    const [integer = '', fraction = ''] = fixed.split('.')
    let trimmed = fraction
    while (trimmed.length > minimumDecimals && trimmed.endsWith('0')) {
      trimmed = trimmed.slice(0, -1)
    }
    fixed = trimmed ? `${integer}.${trimmed}` : integer
  }
  const [integer = '', fraction] = fixed.split('.')
  let integerText = grouped ? groupThousands(integer) : integer
  if (integerText === '0' && !integerPattern.includes('0')) {
    // "#" and "?" placeholders do not force a leading zero.
    integerText = ''
  }
  return fraction === undefined ? integerText : `${integerText}.${fraction}`
}

const excelEpoch1900 = Date.UTC(1899, 11, 30)
const excelEpoch1904 = Date.UTC(1904, 0, 1)

function formatSpreadsheetDate(
  serial: number,
  tokens: FormatToken[],
  date1904: boolean
): string {
  const codes = formatTokenText(tokens, 'code')
  const elapsed = tokens.find((token) => token.kind === 'elapsed')
  const totalSeconds = Math.round(serial * 86_400)
  const pad = (value: number): string => String(value).padStart(2, '0')
  if (elapsed) {
    const sign = totalSeconds < 0 ? '-' : ''
    const absolute = Math.abs(totalSeconds)
    const hours = Math.floor(absolute / 3_600)
    const minutes = Math.floor((absolute % 3_600) / 60)
    const seconds = absolute % 60
    if (elapsed.value.startsWith('h')) {
      return `${sign}${hours}:${pad(minutes)}${/s/iu.test(codes) ? `:${pad(seconds)}` : ''}`
    }
    if (elapsed.value.startsWith('m')) {
      return `${sign}${Math.floor(absolute / 60)}:${pad(seconds)}`
    }
    return `${sign}${absolute}`
  }
  if (serial < 0) {
    return formatGeneralNumber(serial)
  }
  // Excel's 1900 system treats 1900 as a leap year; serials before
  // 1900-03-01 are therefore one day off from a plain epoch offset.
  const epoch = date1904
    ? excelEpoch1904
    : serial < 61
      ? excelEpoch1900 + 86_400_000
      : excelEpoch1900
  const date = new Date(epoch + totalSeconds * 1000)
  if (Number.isNaN(date.getTime())) {
    return formatGeneralNumber(serial)
  }
  const hasDate = /[yd]/iu.test(codes) || (/m/iu.test(codes) && !/[hs]/iu.test(codes))
  const hasTime = /[hs]/iu.test(codes)
  const hasSeconds = /s/iu.test(codes)
  const datePart = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  const timePart = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}${
    hasSeconds ? `:${pad(date.getUTCSeconds())}` : ''
  }`
  if (hasDate && hasTime) {
    return `${datePart} ${timePart}`
  }
  return hasTime ? timePart : datePart
}

/**
 * Renders a numeric cell value with its number format. Dates and times are
 * normalized to ISO-like text so search and citations are locale-neutral;
 * numeric formats honour decimals, thousands separators, percent and
 * literal currency text. Unsupported formats (scientific, fractions,
 * conditional sections) fall back to the General representation.
 */
export function formatSpreadsheetNumber(
  raw: string,
  formatCode: string | undefined,
  date1904 = false
): string {
  const value = Number(raw)
  if (!raw || !Number.isFinite(value)) {
    return raw
  }
  if (!formatCode || /^\s*general\s*$/iu.test(formatCode)) {
    return formatGeneralNumber(value)
  }
  const sections = splitFormatSections(formatCode)
  let section = sections[0] ?? ''
  let absolute = false
  if (value < 0 && sections.length > 1) {
    section = sections[1] ?? ''
    absolute = true
  } else if (value === 0 && sections.length > 2) {
    section = sections[2] ?? ''
  }
  if (/\[[<>=]/u.test(section) || /general/iu.test(section.replace(/"[^"]*"/gu, ''))) {
    return formatGeneralNumber(value)
  }
  const tokens = tokenizeFormatSection(section)
  if (tokens.some((token) => token.kind === 'unsupported')) {
    return formatGeneralNumber(value)
  }
  const hasNumber = tokens.some((token) => token.kind === 'number')
  // Unquoted letters only occur in number formats as date/time codes, so
  // their presence wins even when fractional seconds add a "0" run.
  const isDateTime =
    tokens.some((token) => token.kind === 'elapsed') ||
    /[ymdhs]/iu.test(formatTokenText(tokens, 'code'))
  if (isDateTime) {
    return formatSpreadsheetDate(value, tokens, date1904)
  }
  if (!hasNumber) {
    if (tokens.some((token) => token.kind === 'text')) {
      return formatGeneralNumber(value)
    }
    return (
      tokens
        .map((token) =>
          token.kind === 'literal' || token.kind === 'code' ? token.value : ''
        )
        .join('')
        .trim() || formatGeneralNumber(value)
    )
  }
  if (/[0#?]\s*\/\s*[0#?\d]/u.test(section)) {
    return formatGeneralNumber(value)
  }
  const percent = formatTokenText(tokens, 'literal').includes('%')
  const magnitude = Math.abs(value) * (percent ? 100 : 1)
  let rendered = ''
  let numberWritten = false
  for (const token of tokens) {
    if (token.kind === 'literal' || token.kind === 'code') {
      rendered += token.value
    } else if (token.kind === 'number' && !numberWritten) {
      rendered += formatPlaceholderNumber(magnitude, token.value)
      numberWritten = true
    } else if (token.kind === 'text') {
      rendered += raw
    }
  }
  rendered = rendered.trim()
  return value < 0 && !absolute ? `-${rendered}` : rendered
}

function spreadsheetColumnIndex(reference: string | undefined): number | undefined {
  const letters = reference ? /^\$?([A-Za-z]{1,3})/u.exec(reference)?.[1] : undefined
  if (!letters) {
    return undefined
  }
  let index = 0
  for (const letter of letters.toUpperCase()) {
    index = index * 26 + (letter.charCodeAt(0) - 64)
  }
  return index - 1
}

// Empty columns are only padded up to this index so a stray far-right cell
// cannot expand every row into thousands of separators.
const maximumPaddedSpreadsheetColumn = 512

const spreadsheetRowPattern =
  /<(?:\w+:)?row\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g
const spreadsheetCellPattern =
  /<(?:\w+:)?c\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g

function readSpreadsheetCell(
  attributes: string,
  body: string,
  sharedStrings: string[],
  formats: WorkbookFormats
): string {
  const type = readXmlAttribute(attributes, 't')
  if (type === 'inlineStr') {
    const inline = /<(?:\w+:)?is\b[\s\S]*?<\/(?:\w+:)?is>/u.exec(body)?.[0]
    return inline ? extractSpreadsheetString(inline) : ''
  }
  const rawValue = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/u.exec(body)?.[1]
  if (rawValue === undefined) {
    return ''
  }
  const value = decodeXmlEntities(rawValue).trim()
  switch (type) {
    case 's': {
      const index = Number.parseInt(value, 10)
      return Number.isSafeInteger(index) ? (sharedStrings[index] ?? '') : ''
    }
    case 'b':
      return value === '1' ? 'TRUE' : value === '0' ? 'FALSE' : value
    case 'str':
    case 'e':
    case 'd':
      return value
    default: {
      const styleIndex = Number.parseInt(readXmlAttribute(attributes, 's') ?? '0', 10)
      const formatCode = Number.isSafeInteger(styleIndex)
        ? formats.cellFormats[styleIndex]
        : undefined
      return formatSpreadsheetNumber(value, formatCode, formats.date1904)
    }
  }
}

// Upper bound on cells filled from vertical merges per worksheet.
const maximumMergedFillCells = 100_000

type VerticalMergeFill = { column: number; sourceRow: number }

/**
 * Finds single-column vertical merges (for example a category in A2:A5)
 * so every covered row can repeat the category. Horizontal and block
 * merges, typically titles, keep their value only in the top-left cell.
 */
function readVerticalMerges(xml: string): Map<number, VerticalMergeFill[]> {
  const fills = new Map<number, VerticalMergeFill[]>()
  let filled = 0
  for (const tag of xml.match(/<(?:\w+:)?mergeCell\b[^>]*>/g) ?? []) {
    const match = /^\$?([A-Za-z]{1,3})\$?(\d+):\$?([A-Za-z]{1,3})\$?(\d+)$/u.exec(
      readXmlAttribute(tag, 'ref') ?? ''
    )
    if (!match) {
      continue
    }
    const startColumn = spreadsheetColumnIndex(match[1])
    const endColumn = spreadsheetColumnIndex(match[3])
    const startRow = Number.parseInt(match[2] ?? '', 10)
    const endRow = Number.parseInt(match[4] ?? '', 10)
    if (
      startColumn === undefined ||
      startColumn !== endColumn ||
      startColumn > maximumPaddedSpreadsheetColumn ||
      !(endRow > startRow)
    ) {
      continue
    }
    if (filled + endRow - startRow > maximumMergedFillCells) {
      break
    }
    filled += endRow - startRow
    for (let row = startRow + 1; row <= endRow; row += 1) {
      const list = fills.get(row) ?? []
      list.push({ column: startColumn, sourceRow: startRow })
      fills.set(row, list)
    }
  }
  return fills
}

function extractWorksheetText(
  xml: string,
  sharedStrings: string[],
  formats: WorkbookFormats = { cellFormats: [], date1904: false }
): string {
  const merges = readVerticalMerges(xml)
  const mergeSources = new Map<string, string>()
  const mergeSourceKeys = new Set(
    [...merges.values()].flat().map((fill) => `${fill.column}:${fill.sourceRow}`)
  )
  const rows: string[] = []
  let sawRow = false
  let rowNumber = 0
  for (const rowMatch of xml.matchAll(spreadsheetRowPattern)) {
    sawRow = true
    const declaredRow = Number.parseInt(
      readXmlAttribute(rowMatch[1] ?? '', 'r') ?? '',
      10
    )
    rowNumber = Number.isSafeInteger(declaredRow) && declaredRow > 0
      ? declaredRow
      : rowNumber + 1
    const cells: string[] = []
    for (const cellMatch of (rowMatch[2] ?? '').matchAll(spreadsheetCellPattern)) {
      const attributes = cellMatch[1] ?? ''
      const column = spreadsheetColumnIndex(readXmlAttribute(attributes, 'r'))
      if (
        column !== undefined &&
        column > cells.length &&
        column <= maximumPaddedSpreadsheetColumn
      ) {
        cells.push(...Array<string>(column - cells.length).fill(''))
      }
      cells.push(
        readSpreadsheetCell(attributes, cellMatch[2] ?? '', sharedStrings, formats)
          .replace(/\s*\n\s*/g, ' ')
          .replaceAll('\t', ' ')
          .trim()
      )
    }
    for (const [column, value] of cells.entries()) {
      const key = `${column}:${rowNumber}`
      if (value && mergeSourceKeys.has(key)) {
        mergeSources.set(key, value)
      }
    }
    for (const fill of merges.get(rowNumber) ?? []) {
      const value = mergeSources.get(`${fill.column}:${fill.sourceRow}`)
      if (!value || cells.length === 0) {
        // Rows with no other content are not materialized just for a merge.
        continue
      }
      if (fill.column >= cells.length) {
        cells.push(...Array<string>(fill.column + 1 - cells.length).fill(''))
      }
      if (!cells[fill.column]) {
        cells[fill.column] = value
      }
    }
    const row = cells.join('\t').trimEnd()
    if (row.trim()) {
      rows.push(row)
    }
  }
  if (!sawRow) {
    return extractXmlText(xml)
  }
  return rows.join('\n')
}

export function readOfficeArchive(
  buffer: Buffer,
  patterns: RegExp[]
): Record<string, Uint8Array> {
  let archive: Record<string, Uint8Array>
  let entryCount = 0
  let selectedBytes = 0
  try {
    archive = unzipSync(new Uint8Array(buffer), {
      filter: (file) => {
        entryCount += 1
        if (entryCount > 10_000) {
          throw new Error('Office 文档包含过多压缩条目')
        }
        const selected = patterns.some((pattern) =>
          pattern.test(file.name)
        )
        if (!selected) {
          return false
        }
        if (file.originalSize > 10 * 1024 * 1024) {
          throw new Error('Office 文档单个内容条目过大')
        }
        selectedBytes += file.originalSize
        if (selectedBytes > 50 * 1024 * 1024) {
          throw new Error('Office 文档解压后内容超过安全限制')
        }
        return true
      }
    })
  } catch {
    throw new Error('Office 文档已损坏或不是有效的 Open XML 文件')
  }
  return archive
}

function readXmlAttribute(tag: string, name: string): string | undefined {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`\\s${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'u').exec(tag)
  const value = match?.[1] ?? match?.[2]
  return value === undefined ? undefined : decodeXmlEntities(value)
}

/**
 * Maps worksheet part paths (for example xl/worksheets/sheet3.xml) to the
 * user-visible sheet name and its 1-based position in workbook order.
 */
function readWorkbookSheets(
  workbookData: Uint8Array | undefined,
  relationshipsData: Uint8Array | undefined
): Map<string, { name: string; position: number }> {
  const result = new Map<string, { name: string; position: number }>()
  if (!workbookData || !relationshipsData) {
    return result
  }
  const targets = new Map<string, string>()
  const relationships = Buffer.from(relationshipsData).toString('utf8')
  for (const tag of relationships.match(/<(?:\w+:)?Relationship\b[^>]*>/g) ?? []) {
    const id = readXmlAttribute(tag, 'Id')
    const target = readXmlAttribute(tag, 'Target')
    if (!id || !target || readXmlAttribute(tag, 'TargetMode') === 'External') {
      continue
    }
    const path = target.startsWith('/')
      ? target.slice(1)
      : `xl/${target}`.replace(/(^|\/)\.\//g, '$1')
    targets.set(id, path)
  }
  const workbook = Buffer.from(workbookData).toString('utf8')
  let position = 0
  for (const tag of workbook.match(/<(?:\w+:)?sheet\b[^>]*>/g) ?? []) {
    position += 1
    const name = readXmlAttribute(tag, 'name')?.trim()
    const relationshipId = /\s[\w]+:id\s*=\s*"([^"]*)"/u.exec(tag)?.[1]
    const path = relationshipId ? targets.get(relationshipId) : undefined
    if (name && path && !result.has(path)) {
      result.set(path, { name: name.slice(0, 120), position })
    }
  }
  return result
}

function docxBlockText(xml: string): string {
  return scanDocxBlocks(xml)
    .map((block) => block.text)
    .filter(Boolean)
    .join('\n')
}

function readArchiveText(
  archive: Record<string, Uint8Array>,
  path: string
): string | undefined {
  const data = archive[path]
  return data ? Buffer.from(data).toString('utf8') : undefined
}

/**
 * Collects text from header or footer parts. Sections usually repeat the
 * same header in several parts (first page, even pages, per section), so
 * identical lines are kept once.
 */
function extractDocxHeaderFooter(
  archive: Record<string, Uint8Array>,
  kind: 'header' | 'footer'
): string {
  const pattern = new RegExp(`^word/${kind}(\\d*)\\.xml$`, 'u')
  const lines = new Set<string>()
  for (const [path] of Object.entries(archive)
    .filter(([path]) => pattern.test(path))
    .sort(([left], [right]) =>
      left.localeCompare(right, undefined, { numeric: true })
    )) {
    const text = docxBlockText(readArchiveText(archive, path) ?? '')
    for (const line of text.split('\n')) {
      if (line.trim()) {
        lines.add(line)
      }
    }
  }
  return [...lines].join('\n')
}

function extractDocxNotes(
  xml: string | undefined,
  kind: DocxNoteKind,
  numbers: Map<string, number>
): string {
  if (!xml) {
    return ''
  }
  const notes: Array<{ number: number; text: string }> = []
  const unreferenced: string[] = []
  const pattern = new RegExp(
    `<w:${kind}\\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</w:${kind}>)`,
    'gu'
  )
  for (const match of xml.matchAll(pattern)) {
    const attributes = match[1] ?? ''
    const type = readXmlAttribute(attributes, 'w:type')
    if (type && type !== 'normal') {
      // separator, continuationSeparator and continuationNotice
      continue
    }
    const text = docxBlockText(match[2] ?? '').replace(/\s*\n\s*/g, ' ')
    if (!text) {
      continue
    }
    const id = readXmlAttribute(attributes, 'w:id')
    const number = id === undefined ? undefined : numbers.get(id)
    if (number === undefined) {
      unreferenced.push(text)
    } else {
      notes.push({ number, text })
    }
  }
  return [
    ...notes
      .sort((left, right) => left.number - right.number)
      .map((note) => `[${note.number}] ${note.text}`),
    ...unreferenced
  ].join('\n')
}

function extractDocxComments(xml: string | undefined): string {
  if (!xml) {
    return ''
  }
  const comments: string[] = []
  for (const match of xml.matchAll(
    /<w:comment\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/w:comment>)/gu
  )) {
    const text = docxBlockText(match[2] ?? '').replace(/\s*\n\s*/g, ' ')
    if (!text) {
      continue
    }
    const author = readXmlAttribute(match[1] ?? '', 'w:author')?.trim()
    comments.push(author ? `${author}：${text}` : text)
  }
  return comments.join('\n')
}

function parseDocxArchive(
  archive: Record<string, Uint8Array>
): ParsedSection[] {
  const documentXml = readArchiveText(archive, 'word/document.xml')
  if (documentXml === undefined) {
    return []
  }
  // Notes are numbered in the order they are first referenced, which is
  // what Word displays; raw w:id values start at 1 or 2 depending on the
  // producer and are not shown to readers.
  const noteNumbers: Record<DocxNoteKind, Map<string, number>> = {
    footnote: new Map(),
    endnote: new Map()
  }
  const sections = extractDocxSections(documentXml, {
    noteReference: (kind, id) => {
      const numbers = noteNumbers[kind]
      let number = numbers.get(id)
      if (number === undefined) {
        number = numbers.size + 1
        numbers.set(id, number)
      }
      return kind === 'footnote' ? `[${number}]` : `[尾注 ${number}]`
    }
  })
  const auxiliary: Array<[string, string]> = [
    ['页眉', extractDocxHeaderFooter(archive, 'header')],
    ['页脚', extractDocxHeaderFooter(archive, 'footer')],
    [
      '脚注',
      extractDocxNotes(
        readArchiveText(archive, 'word/footnotes.xml'),
        'footnote',
        noteNumbers.footnote
      )
    ],
    [
      '尾注',
      extractDocxNotes(
        readArchiveText(archive, 'word/endnotes.xml'),
        'endnote',
        noteNumbers.endnote
      ).replace(/^\[(\d+)\]/gmu, '[尾注 $1]')
    ],
    ['批注', extractDocxComments(readArchiveText(archive, 'word/comments.xml'))]
  ]
  for (const [locator, content] of auxiliary) {
    if (content) {
      sections.push({ locator, content, blockKind: 'text' })
    }
  }
  return sections
}

/**
 * Extracts text from DrawingML (slides, notes, shapes). Text runs inside a
 * paragraph are concatenated without separators, paragraphs and line
 * breaks become newlines, and tables are emitted as tab-separated rows.
 * mc:Fallback duplicates are skipped.
 */
export function extractDrawingText(xml: string): string {
  const parts: string[] = []
  let textDepth = 0
  let fallbackDepth = 0
  let cellDepth = 0
  let lastIndex = 0
  xmlTokenPattern.lastIndex = 0
  for (let match = xmlTokenPattern.exec(xml); match; match = xmlTokenPattern.exec(xml)) {
    if (textDepth > 0 && fallbackDepth === 0) {
      const raw = xml.slice(lastIndex, match.index)
      if (raw) {
        parts.push(decodeXmlEntities(raw))
      }
    }
    lastIndex = xmlTokenPattern.lastIndex
    if (match[1] !== undefined) {
      if (textDepth > 0 && fallbackDepth === 0) {
        parts.push(match[1])
      }
      continue
    }
    const name = match[3]
    if (!name) {
      continue
    }
    const closing = match[2] === '/'
    const selfClosing = !closing && match[5] === '/'
    if (name === 'mc:Fallback') {
      if (closing) {
        fallbackDepth = Math.max(0, fallbackDepth - 1)
      } else if (!selfClosing) {
        fallbackDepth += 1
      }
      continue
    }
    if (fallbackDepth > 0) {
      continue
    }
    if (name === 'a:t') {
      if (closing) {
        textDepth = Math.max(0, textDepth - 1)
      } else if (!selfClosing) {
        textDepth += 1
      }
      continue
    }
    if (closing) {
      if (name === 'a:p') {
        parts.push(cellDepth > 0 ? ' ' : '\n')
      } else if (name === 'a:tc') {
        cellDepth = Math.max(0, cellDepth - 1)
        parts.push(cellDepth > 0 ? ' ' : '\t')
      } else if (name === 'a:tr') {
        parts.push(cellDepth > 0 ? ' ' : '\n')
      } else if (name === 'a:tbl' || name === 'p:sp' || name === 'p:graphicFrame') {
        parts.push('\n')
      }
      continue
    }
    if (name === 'a:br') {
      parts.push(cellDepth > 0 ? ' ' : '\n')
    } else if (name === 'a:tc' && !selfClosing) {
      cellDepth += 1
    } else if (name === 'a:tc' && selfClosing) {
      parts.push(cellDepth > 0 ? ' ' : '\t')
    }
  }
  return parts
    .join('')
    .split('\n')
    .map((line) =>
      line
        .split('\t')
        .map((cell) => cell.replace(/[ \u00a0]+/g, ' ').trim())
        .join('\t')
        .trimEnd()
    )
    .filter((line) => line.trim())
    .join('\n')
}

function resolveRelationshipTarget(owner: string, target: string): string {
  return posix.normalize(
    target.startsWith('/')
      ? target.slice(1)
      : posix.join(posix.dirname(owner), target)
  )
}

/**
 * Reads the speaker notes linked from a slide. Only the notes body
 * placeholder is used; the slide thumbnail, slide number, date, header and
 * footer placeholders of the notes page are ignored.
 */
export function extractPptxSlideNotes(
  archive: Record<string, Uint8Array>,
  slidePath: string
): string {
  const relationshipsPath = posix.join(
    posix.dirname(slidePath),
    '_rels',
    `${posix.basename(slidePath)}.rels`
  )
  const relationships = archive[relationshipsPath]
  if (!relationships) {
    return ''
  }
  let notesPath: string | undefined
  for (const tag of Buffer.from(relationships)
    .toString('utf8')
    .match(/<(?:\w+:)?Relationship\b[^>]*>/g) ?? []) {
    const type = readXmlAttribute(tag, 'Type') ?? ''
    const target = readXmlAttribute(tag, 'Target')
    if (
      target &&
      /\/notesSlide$/u.test(type) &&
      readXmlAttribute(tag, 'TargetMode') !== 'External'
    ) {
      notesPath = resolveRelationshipTarget(slidePath, target)
      break
    }
  }
  const notes = notesPath ? archive[notesPath] : undefined
  if (!notes) {
    return ''
  }
  const xml = Buffer.from(notes).toString('utf8')
  const bodies: string[] = []
  for (const match of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
    const shape = match[0]
    const placeholder = /<p:ph\b[^>]*>/u.exec(shape)?.[0]
    const type = placeholder ? readXmlAttribute(placeholder, 'type') : undefined
    if (placeholder && type === 'body') {
      const text = extractDrawingText(shape)
      if (text) {
        bodies.push(text)
      }
    }
  }
  return bodies.join('\n')
}

export const pptxNotesArchivePatterns = [
  /^ppt\/slides\/_rels\/[^/]+\.xml\.rels$/,
  /^ppt\/notesSlides\/[^/]+\.xml$/
]

function parseOfficeArchive(
  buffer: Buffer,
  extension: string
): ParsedSection[] {
  const archive = readOfficeArchive(
    buffer,
    extension === '.docx'
      ? [
          /^word\/document\.xml$/,
          /^word\/(?:header|footer)\d*\.xml$/,
          /^word\/(?:footnotes|endnotes|comments)\.xml$/
        ]
      : extension === '.xlsx'
        ? [
            /^xl\/sharedStrings\.xml$/,
            /^xl\/styles\.xml$/,
            /^xl\/workbook\.xml$/,
            /^xl\/_rels\/workbook\.xml\.rels$/,
            /^xl\/worksheets\/sheet\d+\.xml$/
          ]
        : [
            /^ppt\/presentation\.xml$/,
            /^ppt\/_rels\/presentation\.xml\.rels$/,
            /^ppt\/slides\/[^/]+\.xml$/,
            ...pptxNotesArchivePatterns
          ]
  )

  if (extension === '.docx') {
    return parseDocxArchive(archive)
  }

  if (extension === '.xlsx') {
    const sharedStrings = extractSharedStrings(
      archive['xl/sharedStrings.xml']
        ? Buffer.from(archive['xl/sharedStrings.xml']).toString('utf8')
        : undefined
    )
    const sheetNames = readWorkbookSheets(
      archive['xl/workbook.xml'],
      archive['xl/_rels/workbook.xml.rels']
    )
    const formats = readWorkbookFormats(
      archive['xl/styles.xml'],
      archive['xl/workbook.xml']
    )
    const worksheets = Object.entries(archive)
      .filter(([path]) => /^xl\/worksheets\/sheet\d+\.xml$/u.test(path))
      .map(([path, data]) => {
        const fileNumber =
          Number.parseInt(/sheet(\d+)\.xml$/u.exec(path)?.[1] ?? '', 10) || 1
        const sheet = sheetNames.get(path)
        return {
          order: sheet ? sheet.position : Number.MAX_SAFE_INTEGER,
          fileNumber,
          section: {
            locator: sheet
              ? `工作表 ${sheet.position} · ${sheet.name}`
              : `工作表 ${fileNumber}`,
            content: extractWorksheetText(
              Buffer.from(data).toString('utf8'),
              sharedStrings,
              formats
            ),
            blockKind: 'table' as const
          }
        }
      })
      .sort(
        (left, right) =>
          left.order - right.order || left.fileNumber - right.fileNumber
      )
      .map(({ section }) => section)
      .filter((section) => section.content.length > 0)
    if (worksheets.length > 0) {
      return worksheets
    }
    const content = sharedStrings.filter(Boolean).join('\n')
    return content
      ? [{ locator: '共享字符串', content, blockKind: 'table' }]
      : []
  }

  const sections: ParsedSection[] = []
  for (const [index, path] of resolvePptxSlidePaths(archive, false).entries()) {
    const data = archive[path]
    const locator = `幻灯片 ${index + 1}`
    const content = data ? extractDrawingText(Buffer.from(data).toString('utf8')) : ''
    if (content) {
      sections.push({ locator, content, blockKind: 'slide' })
    }
    const notes = extractPptxSlideNotes(archive, path)
    if (notes) {
      sections.push({ locator: `${locator} · 备注`, content: notes, blockKind: 'slide' })
    }
  }
  return sections
}

/**
 * Returns slide part paths in presentation order (p:sldIdLst), falling back
 * to numeric file order when presentation.xml is missing. In strict mode a
 * slide id that does not resolve to an archive entry is an error; otherwise
 * it is skipped.
 */
export function resolvePptxSlidePaths(
  archive: Record<string, Uint8Array>,
  strict: boolean
): string[] {
  const text = (name: string): string => {
    const data = archive[name]
    return data ? Buffer.from(data).toString('utf8') : ''
  }
  const targets = new Map<string, string>()
  for (const tag of text('ppt/_rels/presentation.xml.rels').match(
    /<(?:\w+:)?Relationship\b[^>]*>/gu
  ) ?? []) {
    const id = readXmlAttribute(tag, 'Id')
    const target = readXmlAttribute(tag, 'Target')
    if (id && target && readXmlAttribute(tag, 'TargetMode') !== 'External') {
      targets.set(id, resolveRelationshipTarget('ppt/presentation.xml', target))
    }
  }
  const slideIds =
    text('ppt/presentation.xml').match(/<(?:\w+:)?sldId\b[^>]*>/gu) ?? []
  if (slideIds.length === 0) {
    return Object.keys(archive)
      .filter((path) => /^ppt\/slides\/slide\d+\.xml$/u.test(path))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
  }
  const paths: string[] = []
  for (const tag of slideIds) {
    const relationshipId = /\s[\w]+:id\s*=\s*["']([^"']*)["']/u.exec(tag)?.[1]
    const path = relationshipId ? targets.get(relationshipId) : undefined
    if (!path || !archive[path]) {
      if (strict) {
        throw new Error('PPTX 幻灯片关系无效')
      }
      continue
    }
    paths.push(path)
  }
  return paths
}

async function parsePdf(
  buffer: Buffer,
  signal?: AbortSignal
): Promise<{
  sections: ParsedSection[]
  pageCount: number
  truncated: boolean
}> {
  const extracted = await extractPdfTextPages(buffer, { signal })
  return {
    pageCount: extracted.pageCount,
    truncated: extracted.truncated,
    sections: extracted.pages
      .filter((page) => page.content.length > 0)
      .map((page) => ({
        locator: `第 ${page.pageNumber} 页`,
        content: page.content,
        pageNumber: page.pageNumber,
        blockKind: 'text'
      }))
  }
}

export type PdfTextPage = {
  pageNumber: number
  content: string
}

export type PdfTextExtraction = {
  pages: PdfTextPage[]
  pageCount: number
  truncated: boolean
}

export type PdfTextExtractionOptions = {
  maximumPages?: number
  maximumCharacters?: number
  signal?: AbortSignal
}

export class DocumentTextUnavailableError extends Error {
  constructor(message = '文档中没有可索引的文本内容') {
    super(message)
    this.name = 'DocumentTextUnavailableError'
  }
}

type PdfTextItem = {
  str?: string
  hasEOL?: boolean
  transform?: ArrayLike<number>
  height?: number
}

type PdfTextReconstructionState = {
  lines: string[]
  line: string[]
  lineCharacterCount: number
  characterCount: number
  previousY?: number
  previousHeight: number
}

function flushPdfTextLine(state: PdfTextReconstructionState): void {
  if (state.lineCharacterCount > 0) {
    const value = state.line.join(' ')
    state.lines.push(value)
    state.characterCount +=
      (state.lines.length > 1 ? 1 : 0) + value.length
  }
  state.line = []
  state.lineCharacterCount = 0
}

function consumePdfTextItems(
  state: PdfTextReconstructionState,
  items: readonly unknown[],
  maximumCharacters: number
): 'complete' | 'limit' | 'truncated' {
  for (const candidate of items) {
    if (typeof candidate !== 'object' || candidate === null) {
      continue
    }
    const item = candidate as PdfTextItem
    const value = typeof item.str === 'string' ? item.str.trim() : ''
    const y =
      item.transform && Number.isFinite(item.transform[5])
        ? Number(item.transform[5])
        : undefined
    const height =
      typeof item.height === 'number' && Number.isFinite(item.height)
        ? Math.abs(item.height)
        : 0
    const coordinateLineBreak =
      state.line.length > 0 &&
      y !== undefined &&
      state.previousY !== undefined &&
      Math.abs(y - state.previousY) >
        Math.max(3, state.previousHeight * 0.8, height * 0.8)
    if (coordinateLineBreak) {
      flushPdfTextLine(state)
    }
    if (value) {
      const lineSeparator = state.line.length > 0 ? 1 : 0
      const documentSeparator =
        state.line.length === 0 && state.lines.length > 0 ? 1 : 0
      const available =
        maximumCharacters -
        state.characterCount -
        state.lineCharacterCount -
        lineSeparator -
        documentSeparator
      if (available <= 0) {
        return 'truncated'
      }
      const limited = value.slice(0, available)
      state.line.push(limited)
      state.lineCharacterCount += lineSeparator + limited.length
      if (limited.length < value.length) {
        return 'truncated'
      }
    }
    if (item.hasEOL) {
      flushPdfTextLine(state)
      state.previousY = undefined
      state.previousHeight = 0
    } else if (y !== undefined) {
      state.previousY = y
      state.previousHeight = height
    }
    if (
      state.characterCount +
        state.lineCharacterCount +
        (state.line.length > 0 && state.lines.length > 0 ? 1 : 0) >=
      maximumCharacters
    ) {
      return 'limit'
    }
  }
  return 'complete'
}

async function reconstructPdfTextStream(
  stream: ReadableStream,
  maximumCharacters: number,
  signal?: AbortSignal
): Promise<{ content: string; truncated: boolean }> {
  const reader = stream.getReader()
  const state: PdfTextReconstructionState = {
    lines: [],
    line: [],
    lineCharacterCount: 0,
    characterCount: 0,
    previousHeight: 0
  }
  let truncated = false
  try {
    while (true) {
      signal?.throwIfAborted()
      const result = await reader.read()
      if (result.done) {
        break
      }
      const chunk = result.value as {
        items?: readonly unknown[]
      }
      const consumption = consumePdfTextItems(
        state,
        chunk.items ?? [],
        maximumCharacters
      )
      if (consumption === 'truncated') {
        truncated = true
        break
      }
      if (consumption === 'limit') {
        const lookahead = await reader.read()
        truncated = !lookahead.done
        break
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  flushPdfTextLine(state)
  return {
    content: state.lines.join('\n'),
    truncated
  }
}

export async function extractPdfTextPages(
  buffer: Buffer,
  options: PdfTextExtractionOptions = {}
): Promise<PdfTextExtraction> {
  const maximumPages = options.maximumPages ?? maximumPdfPageCount
  const maximumCharacters =
    options.maximumCharacters ?? maximumDocumentExtractedCharacters
  if (
    !Number.isSafeInteger(maximumPages) ||
    maximumPages < 1 ||
    maximumPages > maximumPdfPageCount
  ) {
    throw new RangeError(
      `PDF page limit must be between 1 and ${maximumPdfPageCount}`
    )
  }
  if (
    !Number.isSafeInteger(maximumCharacters) ||
    maximumCharacters < 1 ||
    maximumCharacters > maximumDocumentExtractedCharacters
  ) {
    throw new RangeError(
      `PDF character limit must be between 1 and ${maximumDocumentExtractedCharacters}`
    )
  }
  options.signal?.throwIfAborted()
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    // Electron's main process identifies itself as process.type ===
    // "browser", so PDF.js otherwise selects DOM font factories even
    // though no document exists there.
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
    useSystemFonts: false,
    useWorkerFetch: false
  })
  const abortLoading = (): void => {
    void loadingTask.destroy()
  }
  options.signal?.addEventListener('abort', abortLoading, { once: true })
  const pages: PdfTextPage[] = []
  let remainingCharacters = maximumCharacters
  let truncated = false
  try {
    const document = await loadingTask.promise
    options.signal?.throwIfAborted()
    if (document.numPages > maximumPages) {
      throw new Error(
        `PDF 有 ${document.numPages} 页，超过 ${maximumPages} 页限制`
      )
    }
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      options.signal?.throwIfAborted()
      const page = await document.getPage(pageNumber)
      try {
        const reconstructed = await reconstructPdfTextStream(
          page.streamTextContent(),
          remainingCharacters,
          options.signal
        )
        pages.push({ pageNumber, content: reconstructed.content })
        remainingCharacters -= reconstructed.content.length
        if (reconstructed.truncated || remainingCharacters === 0) {
          truncated =
            reconstructed.truncated || pageNumber < document.numPages
          break
        }
      } finally {
        page.cleanup()
      }
    }
    return { pages, pageCount: document.numPages, truncated }
  } finally {
    options.signal?.removeEventListener('abort', abortLoading)
    await loadingTask.destroy()
  }
}

export function assertDocumentBuffer(buffer: Buffer): void {
  if (buffer.byteLength === 0) {
    throw new Error('文档内容为空')
  }
  if (buffer.byteLength > maximumDocumentBytes) {
    throw new Error('单个文档不能超过 20MB')
  }
}

function limitParsedSections(
  sections: readonly ParsedSection[]
): {
  content: string
  sections: ParsedSection[]
  truncated: boolean
} {
  if (sections.length > maximumDocumentSections) {
    throw new Error(
      `文档包含超过 ${maximumDocumentSections.toLocaleString('en-US')} 个分区`
    )
  }
  const limited: ParsedSection[] = []
  let remaining = maximumDocumentExtractedCharacters
  let truncated = false
  for (const section of sections) {
    if (!section.content) {
      continue
    }
    const separatorLength = limited.length > 0 ? 2 : 0
    if (remaining <= separatorLength) {
      truncated = true
      break
    }
    const maximumSectionLength = remaining - separatorLength
    const content = section.content.slice(0, maximumSectionLength)
    if (content) {
      limited.push(
        content === section.content ? section : { ...section, content }
      )
      remaining -= separatorLength + content.length
    }
    if (content.length < section.content.length) {
      truncated = true
      break
    }
  }
  if (limited.length < sections.filter((section) => section.content).length) {
    truncated = true
  }
  return {
    content: limited.map((section) => section.content).join('\n\n'),
    sections: limited,
    truncated
  }
}

export async function parseDocument(
  name: string,
  buffer: Buffer,
  signal?: AbortSignal
): Promise<ParsedDocument> {
  assertDocumentBuffer(buffer)
  signal?.throwIfAborted()

  const extension = extname(name).toLowerCase()
  let sections: ParsedSection[]
  let pageCount: number | undefined
  let extractionTruncated = false
  if (extension === '.pdf') {
    const parsedPdf = await parsePdf(buffer, signal)
    sections = parsedPdf.sections
    pageCount = parsedPdf.pageCount
    extractionTruncated = parsedPdf.truncated
  } else if (['.docx', '.xlsx', '.pptx'].includes(extension)) {
    sections = parseOfficeArchive(buffer, extension)
  } else if (['.html', '.htm'].includes(extension)) {
    const content = loadHtmlToText().convert(decodeText(buffer), {
      wordwrap: false,
      selectors: [
        { selector: 'script', format: 'skip' },
        { selector: 'style', format: 'skip' }
      ]
    }).trim()
    sections = content ? [{ locator: '网页正文', content }] : []
  } else if (textExtensions.has(extension)) {
    const content = decodeText(buffer).trim()
    sections = content ? [{ locator: '全文', content }] : []
  } else {
    throw new Error(`不支持的文档类型：${extension || '未知'}`)
  }

  signal?.throwIfAborted()
  const limited = limitParsedSections(sections)
  if (!limited.content) {
    throw new DocumentTextUnavailableError()
  }
  return {
    title: name.replace(/\.[^.]+$/, ''),
    sourceFormat: extension || 'unknown',
    content: limited.content,
    sections: limited.sections,
    warnings: limited.truncated || extractionTruncated
      ? ['文档提取文本超过 5,000,000 字符，已截断']
      : [],
    ...(pageCount === undefined ? {} : { pageCount })
  }
}

function splitNatural(
  content: string,
  maximumLength: number,
  overlap: number,
  maximumParts = maximumDocumentChunks
): string[] {
  if (maximumParts < 1 && content.trim()) {
    throw new Error(
      `文档分块超过 ${maximumDocumentChunks.toLocaleString('en-US')} 个，请增大分块长度或缩小文档`
    )
  }
  const chunks: string[] = []
  let offset = 0
  while (offset < content.length) {
    let end = Math.min(offset + maximumLength, content.length)
    if (end < content.length) {
      const lowerBoundary = offset + Math.floor(maximumLength / 2)
      const candidates = [
        content.lastIndexOf('\n\n', end),
        content.lastIndexOf('\n', end),
        content.lastIndexOf('。', end),
        content.lastIndexOf('！', end),
        content.lastIndexOf('？', end),
        content.lastIndexOf('. ', end)
      ]
      const boundary = Math.max(...candidates)
      if (boundary >= lowerBoundary) {
        end = boundary + (content.startsWith('\n\n', boundary) ? 2 : 1)
      }
    }
    const value = content.slice(offset, end).trim()
    if (value) {
      if (chunks.length >= maximumParts) {
        throw new Error(
          `文档分块超过 ${maximumDocumentChunks.toLocaleString('en-US')} 个，请增大分块长度或缩小文档`
        )
      }
      chunks.push(value)
    }
    if (end >= content.length) {
      break
    }
    offset = Math.max(offset + 1, end - overlap)
  }
  return chunks
}

type StructuredSection = {
  locator: string
  heading?: string
  content: string
  pageNumber?: number
  headingPath?: string[]
  blockKind?: DocumentBlockKind
}

function sectionMetadata(
  section: ParsedSection
): Pick<
  StructuredSection,
  'pageNumber' | 'headingPath' | 'blockKind'
> {
  return {
    ...(section.pageNumber === undefined
      ? {}
      : { pageNumber: section.pageNumber }),
    ...(section.headingPath
      ? { headingPath: [...section.headingPath] }
      : {}),
    ...(section.blockKind ? { blockKind: section.blockKind } : {})
  }
}

function chunkMetadata(
  section: Pick<
    StructuredSection,
    'pageNumber' | 'headingPath' | 'blockKind'
  >
): Pick<DocumentChunk, 'pageNumber' | 'headingPath' | 'blockKind'> {
  return {
    ...(section.pageNumber === undefined
      ? {}
      : { pageNumber: section.pageNumber }),
    ...(section.headingPath
      ? { headingPath: [...section.headingPath] }
      : {}),
    ...(section.blockKind ? { blockKind: section.blockKind } : {})
  }
}

function structuredSections(document: ParsedDocument): StructuredSection[] {
  const result: StructuredSection[] = []
  const append = (section: StructuredSection): void => {
    if (!section.content) {
      return
    }
    if (result.length >= maximumDocumentSections) {
      throw new Error(
        `文档包含超过 ${maximumDocumentSections.toLocaleString('en-US')} 个结构分区`
      )
    }
    result.push(section)
  }
  for (const section of document.sections) {
    const sectionStart = result.length
    let heading: string | undefined
    let headingPath = section.headingPath
      ? [...section.headingPath].slice(0, maximumHeadingDepth)
      : undefined
    const headingHierarchy: Array<string | undefined> = []
    let body: string[] = []
    const flush = (): void => {
      const content = body.join('\n').trim()
      if (content) {
        append({
          locator: heading
            ? `${section.locator} · ${heading}`.slice(0, 8_192)
            : section.locator,
          heading,
          content,
          ...sectionMetadata(section),
          ...(headingPath ? { headingPath: [...headingPath] } : {})
        })
      }
      body = []
    }
    let offset = 0
    while (offset <= section.content.length) {
      const lineEnd = section.content.indexOf('\n', offset)
      const rawLine = section.content.slice(
        offset,
        lineEnd < 0 ? section.content.length : lineEnd
      )
      const line = rawLine.endsWith('\r')
        ? rawLine.slice(0, -1)
        : rawLine
      const match = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/u.exec(line)
      if (match) {
        flush()
        const level = match[1]?.length ?? 1
        heading = match[2]?.trim().slice(0, maximumHeadingCharacters)
        headingHierarchy.length = level
        headingHierarchy[level - 1] = heading
        headingPath = headingHierarchy.filter(
          (value): value is string => Boolean(value)
        )
        body.push(line)
      } else {
        body.push(line)
      }
      if (lineEnd < 0) {
        break
      }
      offset = lineEnd + 1
    }
    flush()
    if (result.length === sectionStart) {
      append({
        locator: section.locator,
        content: section.content.trim(),
        ...sectionMetadata(section)
      })
    }
  }
  return result
}

function normalizeContextValue(value: string, maximumLength: number): string {
  return value
    .normalize('NFKC')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .replaceAll('\\', '／')
    .replaceAll('"', "'")
    .slice(0, maximumLength)
}

/**
 * Builds bounded context for embedding/index input without altering the
 * source-derived chunk content used for display and citations.
 */
export function buildChunkContextPrefix(
  documentTitle: string,
  chunk: Pick<
    DocumentChunk,
    'locator' | 'headingPath' | 'pageNumber' | 'blockKind'
  >
): string {
  const fields: string[] = []
  const title = normalizeContextValue(documentTitle, 120)
  if (title) {
    fields.push(`title="${title}"`)
  }
  const headingPath = normalizeContextValue(
    (chunk.headingPath ?? [])
      .slice(0, maximumHeadingDepth)
      .map((heading) => normalizeContextValue(heading, 80))
      .filter(Boolean)
      .join(' > '),
    180
  )
  if (headingPath) {
    fields.push(`heading="${headingPath}"`)
  }
  if (
    chunk.pageNumber !== undefined &&
    Number.isSafeInteger(chunk.pageNumber) &&
    chunk.pageNumber > 0
  ) {
    fields.push(`page="${chunk.pageNumber}"`)
  }
  const locator = normalizeContextValue(chunk.locator, 120)
  if (locator) {
    fields.push(`locator="${locator}"`)
  }
  if (chunk.blockKind) {
    fields.push(`block="${chunk.blockKind}"`)
  }
  if (fields.length === 0) {
    return ''
  }
  return `${`[context ${fields.join(' ')}]`.slice(
    0,
    maximumChunkContextPrefixCharacters - 1
  )}\n`
}

export function chunkDocumentAdvanced(
  document: ParsedDocument,
  settings: KnowledgeChunkingSettings
): DocumentChunk[] {
  if (document.sections.length > maximumDocumentSections) {
    throw new Error(
      `文档包含超过 ${maximumDocumentSections.toLocaleString('en-US')} 个分区`
    )
  }
  if (settings.mode === 'fixed') {
    const result: DocumentChunk[] = []
    for (const section of document.sections) {
      const parts = splitNatural(
        section.content,
        settings.targetCharacters,
        settings.overlapCharacters,
        maximumDocumentChunks - result.length
      )
      for (const content of parts) {
        result.push({
          position: result.length,
          locator: section.locator,
          content,
          ...chunkMetadata(section),
          role: 'standalone'
        })
      }
    }
    return result
  }

  const sections = structuredSections(document)
  if (settings.mode === 'structure') {
    const result: DocumentChunk[] = []
    for (const section of sections) {
      const parts = splitNatural(
        section.content,
        settings.targetCharacters,
        settings.overlapCharacters,
        maximumDocumentChunks - result.length
      )
      for (const content of parts) {
        result.push({
          position: result.length,
          locator: section.locator,
          heading: section.heading,
          content,
          ...chunkMetadata(section),
          role: 'standalone'
        })
      }
    }
    return result
  }

  const result: DocumentChunk[] = []
  for (const section of sections) {
    for (const parentContent of splitNatural(
      section.content,
      settings.parentCharacters,
      0,
      maximumDocumentChunks - result.length
    )) {
      if (result.length >= maximumDocumentChunks) {
        throw new Error(
          `文档分块超过 ${maximumDocumentChunks.toLocaleString('en-US')} 个，请增大分块长度或缩小文档`
        )
      }
      const parentPosition = result.length
      result.push({
        position: parentPosition,
        locator: section.locator,
        heading: section.heading,
        content: parentContent,
        ...chunkMetadata(section),
        role: 'parent'
      })
      const childOverlap = Math.min(
        settings.overlapCharacters,
        Math.floor(settings.childCharacters * 0.4)
      )
      for (const childContent of splitNatural(
        parentContent,
        settings.childCharacters,
        childOverlap,
        maximumDocumentChunks - result.length
      )) {
        result.push({
          position: result.length,
          locator: section.locator,
          heading: section.heading,
          content: childContent,
          ...chunkMetadata(section),
          role: 'child',
          parentPosition
        })
      }
    }
  }
  return result
}

export const supportedDocumentExtensions = [
  ...textExtensions,
  '.docx',
  '.htm',
  '.html',
  '.pdf',
  '.pptx',
  '.xlsx'
] as const
