import type { WebContents } from 'electron'
import { ipcChannels } from '../shared/ipc-channels'

/** Sandboxed preview keyboard events cannot bubble to the renderer's modal. */
export function forwardPreviewEscape(contents: WebContents, renderer = contents): () => void {
  const listener = (_event: Electron.Event, input: Electron.Input): void => {
    const frame = contents.focusedFrame
    if (input.type === 'keyDown' && input.key === 'Escape' &&
      frame?.parent === contents.mainFrame && frame.url.startsWith('goodbuddy-html://preview/')) {
      renderer.send(ipcChannels.windowPreviewEscape)
    }
  }
  contents.on('before-input-event', listener)
  return () => contents.removeListener('before-input-event', listener)
}
