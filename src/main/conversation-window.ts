import { screen, type BrowserWindow, type HandlerDetails, type Rectangle, type WindowOpenHandlerResponse } from 'electron'
import { conversationWindowPrefix } from '../shared/conversation-window-contract'
import { loadConversationWindowBounds, saveConversationWindowBounds } from './conversation-window-state'
import { forwardPreviewEscape } from './preview-escape'

const windows = new Map<string, BrowserWindow>()

/** The window that shows a conversation, if it has one of its own. */
export function findConversationWindow(conversationId: string): BrowserWindow | undefined {
  const window = windows.get(`${conversationWindowPrefix}${conversationId}`)
  return window?.isDestroyed() ? undefined : window
}

export function allowConversationWindow({ frameName, url, features }: Pick<HandlerDetails, 'frameName' | 'url' | 'features'>): WindowOpenHandlerResponse | undefined {
  if (!frameName.startsWith(conversationWindowPrefix) || url !== 'about:blank') return undefined
  return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      // A window that takes the place of another one asks for its position and size.
      ...(features ? {} : { width: 900, height: 700 }),
      minWidth: 520,
      minHeight: 360,
      title: 'GoodBuddy',
      show: false,
      frame: true,
      resizable: true,
      minimizable: true,
      maximizable: true,
      fullscreenable: true,
      skipTaskbar: false,
      focusable: true,
    },
  }
}

/** The main window renders into these windows itself, so they live and end with its page. */
export function manageConversationWindow(main: BrowserWindow, openLink: (details: HandlerDetails) => WindowOpenHandlerResponse): void {
  let count = 0
  main.webContents.on('did-create-window', (child, { frameName }) => {
    if (!frameName.startsWith(conversationWindowPrefix)) return
    windows.set(frameName, child)
    // A covered or hidden main window would otherwise update them about once a second.
    if (count++ === 0) main.webContents.setBackgroundThrottling(false)
    void loadConversationWindowBounds(frameName).then(saved => {
      if (saved && !child.isDestroyed()) child.setBounds(clampBounds(saved))
    })
    // The default menu could reload the page, which would leave the window empty.
    if (process.platform !== 'darwin') child.removeMenu()
    child.webContents.setWindowOpenHandler(openLink)
    child.webContents.on('will-navigate', event => event.preventDefault())
    forwardPreviewEscape(child.webContents, main.webContents)
    child.once('ready-to-show', () => {
      if (!child.isDestroyed()) child.show()
    })
    const close = (): void => {
      if (!child.isDestroyed()) child.destroy()
    }
    const onNavigation = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
      if (details.isMainFrame && !details.isSameDocument) close()
    }
    const save = (): void => {
      if (!child.isDestroyed()) saveConversationWindowBounds(frameName, child.getNormalBounds())
    }
    child.on('move', save)
    child.on('resize', save)
    main.webContents.on('did-start-navigation', onNavigation)
    main.webContents.on('render-process-gone', close)
    main.once('closed', close)
    child.once('closed', () => {
      count--
      if (windows.get(frameName) === child) windows.delete(frameName)
      if (main.isDestroyed()) return
      if (count === 0) main.webContents.setBackgroundThrottling(true)
      main.webContents.removeListener('did-start-navigation', onNavigation)
      main.webContents.removeListener('render-process-gone', close)
      main.removeListener('closed', close)
    })
  })
}

function clampBounds(bounds: Rectangle): Rectangle {
  const { workArea: area } = screen.getDisplayMatching(bounds)
  const width = Math.max(520, Math.min(bounds.width, area.width))
  const height = Math.max(360, Math.min(bounds.height, area.height))
  return {
    width,
    height,
    x: Math.max(area.x, Math.min(bounds.x, area.x + area.width - width)),
    y: Math.max(area.y, Math.min(bounds.y, area.y + area.height - height)),
  }
}
