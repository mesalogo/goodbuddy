import { screen, type BrowserWindow, type HandlerDetails, type Rectangle, type WindowOpenHandlerResponse } from 'electron'
import { voiceAssistantWindowName } from '../../shared/voice-assistant-contracts'

const SIZE = { width: 360, height: 220 }
const MARGIN = 24

/** The main window renders into this window itself, so it is the only one it may open. */
export function allowVoiceAssistantWindow({ frameName, url }: Pick<HandlerDetails, 'frameName' | 'url'>): WindowOpenHandlerResponse | undefined {
  if (frameName !== voiceAssistantWindowName || url !== 'about:blank') return undefined
  return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      ...SIZE,
      title: 'GoodBuddy',
      show: false,
      frame: false,
      // Its invisible border would shift the position the page remembers.
      thickFrame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // Clicks must not take the keyboard away from the application the assistant operates.
      focusable: false
    }
  }
}

/** Shows the floating window while the main window is not the one in use. */
export function manageVoiceAssistantWindow(
  main: BrowserWindow,
  openLink: (details: HandlerDetails) => WindowOpenHandlerResponse
): void {
  main.webContents.on('did-create-window', (child, { frameName, options }) => {
    if (frameName !== voiceAssistantWindowName) return
    child.setBounds(placeWindow(main, options))
    child.webContents.setWindowOpenHandler(openLink)
    child.webContents.on('will-navigate', (event) => event.preventDefault())

    const show = (): void => {
      if (child.isDestroyed()) return
      // Windows was once seen to drop this.
      child.setAlwaysOnTop(true)
      child.showInactive()
    }
    // A minimized window can still report focus, and then nothing would show this one again.
    const hide = (): void => { if (!child.isDestroyed() && !main.isMinimized()) child.hide() }
    const onRestore = (): void => { if (main.isFocused()) hide() }
    const close = (): void => { if (!child.isDestroyed()) child.destroy() }
    // A reload of the main window leaves nobody to render into this one.
    const onNavigation = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
      if (details.isMainFrame && !details.isSameDocument) close()
    }
    main.on('blur', show)
    main.on('minimize', show)
    main.on('focus', hide)
    main.on('restore', onRestore)
    main.webContents.on('did-start-navigation', onNavigation)
    main.webContents.on('render-process-gone', close)
    child.once('closed', () => {
      if (main.isDestroyed()) return
      main.removeListener('blur', show)
      main.removeListener('minimize', show)
      main.removeListener('focus', hide)
      main.removeListener('restore', onRestore)
      main.webContents.removeListener('did-start-navigation', onNavigation)
      main.webContents.removeListener('render-process-gone', close)
    })
    if (main.isMinimized() || !main.isFocused()) show()
  })
}

/** The remembered place, moved onto a connected display, or the corner of the main window's display. */
function placeWindow(main: BrowserWindow, { x, y }: { x?: number; y?: number }): Rectangle {
  const remembered = x !== undefined && y !== undefined ? { x, y, ...SIZE } : undefined
  const { workArea } = screen.getDisplayMatching(remembered ?? main.getBounds())
  const right = workArea.x + workArea.width - SIZE.width
  const bottom = workArea.y + workArea.height - SIZE.height
  if (!remembered) return { x: right - MARGIN, y: bottom - MARGIN, ...SIZE }
  return {
    x: Math.max(workArea.x, Math.min(remembered.x, right)),
    y: Math.max(workArea.y, Math.min(remembered.y, bottom)),
    ...SIZE
  }
}
