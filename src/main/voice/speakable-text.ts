export type SpeakablePiece = {
  text: string
  /** Offset in the original answer just after this piece. */
  end: number
}

// A longer sentence is cut at a comma so an interruption loses less of it.
const MAX_PIECE_LENGTH = 100

/** Turns a streamed Markdown answer into sentences that can be read aloud. */
export class SpeakableTextSplitter {
  private raw = ''
  private position = 0
  private atLineStart = true
  private inCode = false

  get text(): string {
    return this.raw
  }

  push(delta: string): SpeakablePiece[] {
    this.raw += delta
    return this.take(false)
  }

  /** Ends the current sentence, for example before a tool call or at the end. */
  flush(): SpeakablePiece[] {
    return this.take(true)
  }

  private take(final: boolean): SpeakablePiece[] {
    const pieces: SpeakablePiece[] = []
    while (this.position < this.raw.length) {
      if (this.atLineStart) {
        const newline = this.raw.indexOf('\n', this.position)
        const line = this.raw.slice(this.position, newline < 0 ? undefined : newline)
        const start = line.trimStart()
        // Three characters decide whether the line opens or closes a code block.
        if (newline < 0 && !final && start.length < 3) break
        const fence = /^(?:```|~~~)/u.test(start)
        if (fence || this.inCode || start.startsWith('|')) {
          if (newline < 0) {
            if (final) this.position = this.raw.length
            break
          }
          if (fence) this.inCode = !this.inCode
          this.position = newline + 1
          continue
        }
        this.atLineStart = false
      }
      const end = this.sentenceEnd(final)
      if (end === undefined) break
      const text = speakable(this.raw.slice(this.position, end))
      this.atLineStart = this.raw[end - 1] === '\n'
      this.position = end
      if (text) pieces.push({ text, end })
    }
    return pieces
  }

  private sentenceEnd(final: boolean): number | undefined {
    const { raw, position } = this
    for (let index = position; index < raw.length; index++) {
      const character = raw[index]!
      if (character === '\n' || '。！？；'.includes(character)) return index + 1
      if ('.!?'.includes(character)) {
        const next = raw[index + 1]
        // "3.5", "app.ts" and "?a=1" continue; "1. " numbers a list item.
        if (next !== undefined && /\s/u.test(next) && !/\d/u.test(raw[index - 1] ?? '')) return index + 1
      }
      if (index - position >= MAX_PIECE_LENGTH && '，,、：: '.includes(character)) return index + 1
    }
    return final ? raw.length : undefined
  }
}

function speakable(markdown: string): string {
  const text = markdown
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?)+/u, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[\d+\]/gu, '')
    .replace(/https?:\/\/[^\s，。；！？、）)]+/gu, '链接')
    .replace(/<\/?[a-z][^>]*>/giu, '')
    .replace(/\*+|`+|~~|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  return /[\p{L}\p{N}]/u.test(text) ? text : ''
}
