import interItalicUrl from '@fontsource-variable/inter/files/inter-latin-standard-italic.woff2?url'
import interNormalUrl from '@fontsource-variable/inter/files/inter-latin-standard-normal.woff2?url'

const interFaces = [
  { style: 'normal', url: interNormalUrl },
  { style: 'italic', url: interItalicUrl }
] as const

/** Fonts belong to one document, so every window needs its own. */
export function installBundledUiFonts(target: Document = document): void {
  const view = target.defaultView as (Window & typeof globalThis) | null
  if (!view) return
  for (const face of interFaces) {
    target.fonts.add(
      new view.FontFace(
        'Inter Variable',
        `url("${new URL(face.url, document.baseURI).href}") format("woff2-variations")`,
        {
          display: 'swap',
          style: face.style,
          weight: '100 900'
        }
      )
    )
  }
}
