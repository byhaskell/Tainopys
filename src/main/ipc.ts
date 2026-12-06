import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { formatExportDate } from '../shared/dates'
import type {
  DocJson,
  EntryRow,
  ExportRequest,
  ExportResult,
  ExportSelection,
  ImportFile,
  Profile,
  Settings,
  ShareFormat,
  ShareResult,
  UnlockResult,
} from '../shared/types'
import { createBackup, isKnownBackup, lastBackupTime, listBackups, restoreBackup } from './backups'
import * as db from './db'
import { docxToHtml } from './docxImport'
import { buildDocx } from './export/docx'
import { buildExportHtml, shareFileName } from './export/html'
import { registerPrintIpc, renderPdf, renderPng, TooLongForImage } from './export/pdf'
import { selectEntries, selectionBounds } from './export/select'
import { linuxScreenLockWatched } from './screenLock'
import { getDb, getKey, lock, setSession } from './session'
import { setSpellcheck } from './spellcheck'
import { disableTouchId, enableTouchId, touchIdAvailable, unlockKeyWithTouchId } from './touchId'
import { openVerified } from './unlock'
import {
  changePassword,
  createRecoveryCode,
  createVault,
  hasRecoveryCode,
  openWithKey,
  readVault,
  recoverKeyWithCode,
  repairVault,
  unlockKeyWithPassword,
  vaultExists,
} from './vault'

const IMAGE_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
}

async function readImageFile(url: string): Promise<string | null> {
  try {
    const path = fileURLToPath(url)
    const type = IMAGE_TYPES[extname(path).toLowerCase()]
    if (!type) return null
    return `data:${type};base64,${(await readFile(path)).toString('base64')}`
  } catch {
    return null
  }
}

function openSession(opened: db.Db, key: Buffer): void {
  setSession(opened, key)
  setSpellcheck(db.getSettings(opened).spellcheck)
}

function entriesFor(sel: ExportSelection): EntryRow[] {
  if (sel.kind === 'months' && sel.months.length === 0) return []
  const { from, to } = selectionBounds(sel)
  return selectEntries(db.getEntriesBetween(getDb(), from, to), sel)
}

async function exportEntries(req: ExportRequest): Promise<ExportResult> {
  const entries = entriesFor(req.selection)
  if (!entries.length) return 'empty'
  const { name } = db.getProfile(getDb())
  const { diaryFont } = db.getSettings(getDb())
  const first = formatExportDate(entries[0].date)
  const last = formatExportDate(entries[entries.length - 1].date)
  const fileName = `Тайнопис ${first === last ? first : `${first}–${last}`}.${req.format}`
  const options = {
    defaultPath: join(app.getPath('documents'), fileName),
    filters: [{ name: req.format.toUpperCase(), extensions: [req.format] }],
  }
  const parent = BrowserWindow.getFocusedWindow()
  const { canceled, filePath } = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (canceled || !filePath) return 'cancelled'

  const input = { name, entries, columns: req.columns, font: diaryFont }
  const data =
    req.format === 'pdf' ? await renderPdf(buildExportHtml(input)) : await buildDocx(input)
  await writeFile(filePath, data)
  db.setSettings(getDb(), { exportColumns: req.columns })
  return 'saved'
}

async function readDocx(path: string): Promise<ImportFile> {
  const name = basename(path)
  try {
    const [info, data] = await Promise.all([stat(path), readFile(path)])
    return { name, modifiedYear: info.mtime.getFullYear(), html: await docxToHtml(data) }
  } catch {
    return { name, modifiedYear: new Date().getFullYear(), html: null }
  }
}

// The renderer may only read back files the user has just picked in the dialog.
const pickedDocx = new Set<string>()

async function pickDocxFiles(): Promise<string[] | null> {
  getDb()
  const options = {
    title: 'Оберіть файли Word із записами',
    properties: ['openFile', 'multiSelections'] as ('openFile' | 'multiSelections')[],
    filters: [{ name: 'Word', extensions: ['docx'] }],
  }
  const parent = BrowserWindow.getFocusedWindow()
  const { canceled, filePaths } = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options)
  if (canceled) return null
  pickedDocx.clear()
  for (const path of filePaths) pickedDocx.add(path)
  return filePaths
}

async function readDocxFile(path: string): Promise<ImportFile> {
  if (!pickedDocx.has(path)) throw new Error('file was not picked')
  getDb()
  return readDocx(path)
}

const DAY_MS = 24 * 60 * 60_000

const SHARE_FILTERS: Record<ShareFormat, string> = { pdf: 'PDF', docx: 'Word', png: 'Картинка' }

async function shareEntry(date: string, format: ShareFormat): Promise<ShareResult> {
  const content = db.getEntry(getDb(), date)
  if (!content) return 'empty'
  const { name } = db.getProfile(getDb())
  const { diaryFont } = db.getSettings(getDb())
  const options = {
    defaultPath: join(app.getPath('documents'), shareFileName(date, format)),
    filters: [{ name: SHARE_FILTERS[format], extensions: [format] }],
  }
  const parent = BrowserWindow.getFocusedWindow()
  const { canceled, filePath } = parent
    ? await dialog.showSaveDialog(parent, options)
    : await dialog.showSaveDialog(options)
  if (canceled || !filePath) return 'cancelled'

  const input = {
    name,
    entries: [{ date, content }],
    columns: 1 as const,
    font: diaryFont,
    cover: false,
  }
  try {
    const data =
      format === 'docx'
        ? await buildDocx(input)
        : format === 'png'
          ? await renderPng(buildExportHtml(input))
          : await renderPdf(buildExportHtml(input))
    await writeFile(filePath, data)
  } catch (e) {
    if (e instanceof TooLongForImage) return 'too-long'
    throw e
  }
  return 'saved'
}

const handle = (method: string, fn: (...args: never[]) => unknown): void => {
  ipcMain.handle(`diary:${method}`, (_e, ...args) => fn(...(args as never[])))
}

export function registerIpc(): void {
  const dir = app.getPath('userData')

  handle('getStatus', () => {
    const initialized = vaultExists(dir)
    return {
      initialized,
      touchIdAvailable: touchIdAvailable(),
      touchIdEnabled: initialized && touchIdAvailable() && readVault(dir).touchId !== null,
      screenLockWatched: process.platform !== 'linux' || linuxScreenLockWatched(),
      recoveryCodeSet: initialized && hasRecoveryCode(dir),
      version: app.getVersion(),
    }
  })

  let notice: string | null = null

  // The key is already proven right here, so no later failure may look like a wrong password,
  // and backups or vault repair must never block opening the records.
  const startSession = (key: Buffer): UnlockResult => {
    let opened: ReturnType<typeof openVerified> = null
    try {
      opened = openVerified(dir, key)
    } catch {
      opened = null
    }
    if (!opened) return 'unopenable'
    openSession(opened.db, key)
    const notices = [opened.notice]
    try {
      repairVault(dir)
    } catch {
      // The readable copy still works; repair is retried on the next unlock.
    }
    try {
      const last = lastBackupTime(dir)
      if (last === null || Date.now() - last > DAY_MS) createBackup(dir, opened.db, 'daily')
    } catch {
      notices.push('Не вдалося зробити щоденну резервну копію: перевірте, чи є місце на диску.')
    }
    try {
      if (!hasRecoveryCode(dir)) {
        notices.push(
          'Коду відновлення ще немає. Створіть його в «Налаштуваннях», щоб забутий пароль не означав утрату записів.',
        )
      }
    } catch {
      // Status only; never blocks opening.
    }
    notice = notices.filter(Boolean).join(' ') || null
    return 'ok'
  }

  const keyOrUnopenable = async (get: () => Promise<Buffer | null>): Promise<UnlockResult> => {
    let key: Buffer | null
    try {
      key = await get()
    } catch {
      return 'unopenable'
    }
    return key ? startSession(key) : 'wrong'
  }

  handle('setup', async (input: { profile: Profile; password: string; enableTouchId: boolean }) => {
    if (vaultExists(dir)) throw new Error('already initialized')
    const { db: created, key, recoveryCode } = await createVault(dir, input.password)
    db.setProfile(created, input.profile)
    try {
      if (input.enableTouchId && touchIdAvailable()) enableTouchId(dir, key)
    } catch {
      // Touch ID can be turned on later in settings; the recovery code must still be shown.
    }
    setSession(created, key)
    return { recoveryCode }
  })

  handle('unlockWithPassword', (password: string) =>
    keyOrUnopenable(() => unlockKeyWithPassword(dir, password)),
  )

  handle('unlockWithTouchId', () => keyOrUnopenable(() => unlockKeyWithTouchId(dir)))

  handle('recoverWithCode', (code: string, newPassword: string) =>
    keyOrUnopenable(() => recoverKeyWithCode(dir, code, newPassword)),
  )

  handle('createRecoveryCode', (password: string) => {
    getDb()
    return createRecoveryCode(dir, password)
  })

  handle('saveRecoveryCodeFile', async (code: string) => {
    const options = {
      title: "Збережіть код поза цим комп'ютером",
      message: 'Найкраще — на флешку або в місце, до якого має доступ лише власник записів.',
      defaultPath: 'Тайнопис — код відновлення.txt',
      filters: [{ name: 'Текст', extensions: ['txt'] }],
    }
    const parent = BrowserWindow.getFocusedWindow()
    const { canceled, filePath } = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options)
    if (canceled || !filePath) return 'cancelled'
    await writeFile(
      filePath,
      `Код відновлення Тайнопису\n\n${code}\n\nЗ ним можна задати новий пароль, якщо старий забуто.\nЗберігайте окремо від комп'ютера.\n`,
    )
    return 'saved'
  })

  handle('takeNotice', () => {
    const current = notice
    notice = null
    return current
  })

  handle('lock', () => lock())

  handle('getProfile', () => db.getProfile(getDb()))
  handle('setProfile', (p: Profile) => db.setProfile(getDb(), p))
  handle('getSettings', () => db.getSettings(getDb()))
  handle('setSettings', (s: Partial<Settings>) => {
    db.setSettings(getDb(), s)
    if (s.spellcheck !== undefined) setSpellcheck(s.spellcheck)
  })

  handle('setTouchId', (enabled: boolean) => {
    if (enabled && touchIdAvailable()) enableTouchId(dir, getKey())
    else disableTouchId(dir)
  })

  handle('changePassword', (current: string, next: string) => {
    getDb()
    return changePassword(dir, current, next)
  })

  handle('listEntryDates', (month: string) => db.listEntryDates(getDb(), month))
  handle('listEntryMonths', () => db.listEntryMonths(getDb()))
  handle('getEntry', (date: string) => db.getEntry(getDb(), date))
  handle('searchEntries', (query: string) => db.searchEntries(getDb(), query))
  handle('entriesOnThisDay', (date: string) => db.entriesOnThisDay(getDb(), date))
  handle('saveEntry', (date: string, doc: DocJson | null) => db.saveEntry(getDb(), date, doc))
  handle('listVersions', (date: string) => db.listVersions(getDb(), date))
  handle('getVersion', (id: number) => db.getVersion(getDb(), id))
  handle('restoreVersion', (id: number) => {
    db.restoreVersion(getDb(), id)
  })

  handle('listBackups', () => {
    getDb()
    return listBackups(dir)
  })
  handle('backupNow', (reason: 'manual' | 'before-import') => {
    createBackup(dir, getDb(), reason === 'before-import' ? 'before-import' : 'manual')
  })
  handle('restoreBackup', (name: string) => {
    if (!isKnownBackup(dir, name)) return false
    const key = getKey()
    const current = getDb()
    createBackup(dir, current, 'before-restore', new Date(), name)
    current.close()
    let restored = false
    try {
      restored = restoreBackup(dir, name, key)
    } catch {
      restored = false
    }
    // Whatever happened, the session must hold an open database again.
    const opened = openWithKey(dir, key)
    if (!opened) throw new Error('database cannot be opened')
    openSession(opened, key)
    return restored
  })

  handle('countEntries', (sel: ExportSelection) => entriesFor(sel).length)
  handle('exportEntries', exportEntries)
  handle('shareEntry', shareEntry)
  registerPrintIpc()

  handle('pickDocxFiles', pickDocxFiles)
  handle('readDocxFile', readDocxFile)
  handle('readImageFiles', (urls: string[]) => Promise.all(urls.map(readImageFile)))
}
