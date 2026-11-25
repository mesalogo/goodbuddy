/** Capture only a selection wholly inside the chosen answer's visible body. */
export function selectedNoteExcerpt(trigger?: HTMLElement): string | undefined {
  const selection = window.getSelection()
  const message = trigger?.closest('[data-message-id]')
  if (!selection?.anchorNode || !selection.focusNode || !message) return undefined
  const content = [...message.querySelectorAll('.message__content')].find(element =>
    element.contains(selection.anchorNode) && element.contains(selection.focusNode))
  return content ? selection.toString().trim() || undefined : undefined
}
