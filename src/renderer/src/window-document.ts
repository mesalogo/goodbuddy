import { createContext, useContext } from 'react'

/**
 * The document a component is shown in. Windows opened by the main one are
 * rendered through portals, so the global `document` is not always theirs.
 */
export const WindowDocumentContext = createContext<Document>(document)

export function useWindowDocument(): Document {
  return useContext(WindowDocumentContext)
}

/** `instanceof` fails for elements of another window, whose classes are different objects. */
export function isElement(value: unknown): value is HTMLElement {
  return typeof value === 'object' && value !== null && (value as Node).nodeType === 1
}

/** `instanceof Node` for any window. */
export function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && typeof (value as Node).nodeType === 'number'
}

/**
 * Runs in the next frame of the window that shows `owner`: the main window
 * paints none while it is hidden, and the others go on. Returns the cancel.
 */
export function requestFrame(owner: Document | undefined, action: () => void): () => void {
  const view = owner && owner !== document ? owner.defaultView : window
  if (!view) return () => undefined
  const frame = view.requestAnimationFrame(action)
  return () => view.cancelAnimationFrame(frame)
}

/** Gives a window opened by this one its styles, theme and language, and keeps them the same. */
export function mirrorDocument(target: Document): () => void {
  const root = document.documentElement
  const copies = new Map<Node, Node>()
  const copyStyles = (): void => {
    const styles = new Set<Node>(document.querySelectorAll('style, link[rel="stylesheet"]'))
    for (const [style, copy] of copies) {
      if (styles.has(style)) continue
      copy.parentNode?.removeChild(copy)
      copies.delete(style)
    }
    for (const style of styles) {
      if (copies.has(style)) continue
      const copy = target.importNode(style, true)
      if (style instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = style.href
      copies.set(style, copy)
      target.head.append(copy)
    }
  }
  const copyAttributes = (): void => {
    for (const { name } of [...target.documentElement.attributes]) {
      if (!root.hasAttribute(name)) target.documentElement.removeAttribute(name)
    }
    for (const { name, value } of root.attributes) target.documentElement.setAttribute(name, value)
  }
  copyStyles()
  copyAttributes()
  const attributes = new MutationObserver(copyAttributes)
  attributes.observe(root, { attributes: true })
  // Pages and dialogs loaded later bring styles of their own.
  const styles = new MutationObserver(copyStyles)
  styles.observe(document.head, { childList: true })
  return () => {
    attributes.disconnect()
    styles.disconnect()
  }
}
