import { electronApp, optimizer } from '@electron-toolkit/utils'
import { app, BrowserWindow, Menu, powerMonitor, shell } from 'electron'
import icon from '../../resources/icon.png?asset'
import { registerIpc } from './ipc'
import { loadRenderer, webPreferences } from './renderer'
import { watchLinuxScreenLock } from './screenLock'
import { isUnlocked, lock, onLocked } from './session'
import { prepareSpellcheck } from './spellcheck'
import { checkForUpdates, registerUpdater } from './updater'

let mainWindow: BrowserWindow | null = null
let quitting = false
let closeAfterLock = false
let closeFallback: ReturnType<typeof setTimeout> | undefined

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'Тайнопис',
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences,
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  // Let the renderer save the last keystrokes and lock before the window goes away.
  mainWindow.on('close', (e) => {
    if (!isUnlocked() || !mainWindow) return
    e.preventDefault()
    if (closeAfterLock) return
    closeAfterLock = true
    mainWindow.webContents.send('diary:lock-request')
    closeFallback = setTimeout(finishClose, 5000)
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('context-menu', (_, params) => {
    const menu = editMenu(params)
    if (menu) menu.popup()
  })

  // The renderer owns the zoom (it is a setting); here the keys only stop reaching the menu.
  mainWindow.webContents.on('before-input-event', (e, input) => {
    const step = input.type === 'keyDown' && (input.control || input.meta) && ZOOM_KEYS[input.code]
    if (!step) return
    e.preventDefault()
    mainWindow?.webContents.send('diary:zoom-key', step)
  })

  loadRenderer(mainWindow)
}

const ZOOM_KEYS: Record<string, 'in' | 'out' | 'reset'> = {
  Equal: 'in',
  NumpadAdd: 'in',
  Minus: 'out',
  NumpadSubtract: 'out',
  Digit0: 'reset',
  Numpad0: 'reset',
}

function spellingItems(params: Electron.ContextMenuParams): Electron.MenuItemConstructorOptions[] {
  if (!params.misspelledWord) return []
  const suggestions = params.dictionarySuggestions.slice(0, 5)
  return [
    ...(suggestions.length
      ? suggestions.map((word) => ({
          label: word,
          click: () => mainWindow?.webContents.replaceMisspelling(word),
        }))
      : [{ label: 'Немає варіантів', enabled: false }]),
    { type: 'separator' },
  ]
}

function editMenu(params: Electron.ContextMenuParams): Menu | null {
  const flags = params.editFlags
  if (params.isEditable) {
    return Menu.buildFromTemplate([
      ...spellingItems(params),
      { label: 'Вирізати', role: 'cut', enabled: flags.canCut },
      { label: 'Копіювати', role: 'copy', enabled: flags.canCopy },
      { label: 'Вставити', role: 'paste', enabled: flags.canPaste },
      { label: 'Вставити без форматування', role: 'pasteAndMatchStyle', enabled: flags.canPaste },
      { type: 'separator' },
      { label: 'Виділити все', role: 'selectAll', enabled: flags.canSelectAll },
    ])
  }
  if (!params.selectionText) return null
  return Menu.buildFromTemplate([{ label: 'Копіювати', role: 'copy' }])
}

function finishClose(): void {
  if (!closeAfterLock) return
  closeAfterLock = false
  clearTimeout(closeFallback)
  lock()
  if (quitting) app.quit()
  else mainWindow?.close()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('before-quit', () => {
    quitting = true
  })

  // Dropped files or links must never replace the app page (it would keep the preload API).
  app.on('web-contents-created', (_, contents) => {
    contents.on('will-navigate', (e) => e.preventDefault())
  })

  app.whenReady().then(async () => {
    electronApp.setAppUserModelId('com.tainopys.app')
    app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))
    registerIpc()
    registerUpdater()
    onLocked(finishClose)
    const requestLock = (): void => mainWindow?.webContents.send('diary:lock-request')
    powerMonitor.on('lock-screen', requestLock)
    powerMonitor.on('suspend', requestLock)
    // Without this, the close handler's preventDefault makes macOS/Linux cancel shutdown.
    // Electron passes an Event here (see its docs), but the typings declare no argument.
    const onShutdown = (e: Electron.Event): void => {
      e.preventDefault()
      app.quit()
    }
    powerMonitor.on('shutdown', onShutdown as () => void)
    if (process.platform === 'linux') app.on('will-quit', watchLinuxScreenLock(requestLock))
    await prepareSpellcheck()
    createWindow()
    checkForUpdates()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    lock()
    if (process.platform !== 'darwin') app.quit()
  })
}
