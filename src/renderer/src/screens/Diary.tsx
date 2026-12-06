import { type Editor, EditorContent, useEditor } from '@tiptap/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAutosaver } from '../../../shared/autosave'
import { formatDayTitle, monthKey, toDateKey } from '../../../shared/dates'
import { isEmptyDoc } from '../../../shared/doc'
import type { DocJson, Profile, Settings, ShareFormat } from '../../../shared/types'
import { nextZoom } from '../../../shared/zoom'
import { Avatar } from '../components/Avatar'
import { Calendar } from '../components/Calendar'
import { ExportDialog } from '../components/ExportDialog'
import { HistoryDialog } from '../components/HistoryDialog'
import { ImageSizeBar } from '../components/ImageSizeBar'
import { ImageViewer } from '../components/ImageViewer'
import { DownloadIcon, GearIcon, LockIcon } from '../components/icons'
import { OnThisDay } from '../components/OnThisDay'
import { SearchResults } from '../components/SearchResults'
import { SettingsDialog } from '../components/SettingsDialog'
import { ShareDialog } from '../components/ShareDialog'
import { Toolbar } from '../components/Toolbar'
import { UpdateBanner } from '../components/UpdateBanner'
import { diaryExtensions } from '../editor/extensions'
import { insertImageFiles } from '../editor/insertImages'
import { handlePaste } from '../editor/paste'
import { createLocker } from '../hooks/locker'
import { editorInserts } from '../hooks/pending'
import { useIdleLock } from '../hooks/useIdleLock'
import { importFiles } from '../import/runImport'

type Props = { onLocked: () => void }

export function Diary({ onLocked }: Props): React.JSX.Element | null {
  const today = toDateKey(new Date())
  const [profile, setProfile] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  // A new object asks the loader to (re)load the day, even when the date is unchanged.
  const [dayRequest, setDayRequest] = useState({ date: today })
  const selected = dayRequest.date
  const [month, setMonth] = useState(monthKey(today))
  const [entryDates, setEntryDates] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [dialog, setDialog] = useState<'settings' | 'export' | 'history' | 'share' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [query, setQuery] = useState('')
  const [viewing, setViewing] = useState<string | null>(null)
  const loadedDate = useRef<string | null>(null)
  const monthRef = useRef(month)
  monthRef.current = month

  const refreshDates = useCallback(async (m: string) => {
    setEntryDates(await window.diary.listEntryDates(m))
  }, [])

  const autosaver = useMemo(
    () =>
      createAutosaver(async (date, doc) => {
        await window.diary.saveEntry(date, isEmptyDoc(doc) ? null : doc)
        setSaving(false)
        if (monthKey(date) === monthRef.current) await refreshDates(monthRef.current)
      }),
    [refreshDates],
  )

  const editorRef = useRef<Editor | null>(null)
  const editor = useEditor({
    extensions: diaryExtensions,
    editorProps: {
      attributes: { class: 'diary-text' },
      handlePaste: (_view, event) =>
        editorRef.current ? handlePaste(editorRef.current, event) : false,
      handleDrop: (view, event) => {
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) =>
          f.type.startsWith('image/'),
        )
        if (!files.length || !editorRef.current) return false
        event.preventDefault()
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        insertImageFiles(editorRef.current, files, pos)
        return true
      },
      handleDoubleClickOn: (_view, _pos, node) => {
        if (node.type.name !== 'image') return false
        setViewing(String(node.attrs.src))
        return true
      },
    },
    onUpdate: ({ editor: e }) => {
      if (!loadedDate.current) return
      setSaving(true)
      autosaver.schedule(loadedDate.current, e.getJSON() as DocJson)
    },
  })

  editorRef.current = editor

  useEffect(() => {
    Promise.all([window.diary.getProfile(), window.diary.getSettings()]).then(([p, s]) => {
      setProfile(p)
      setSettings(s)
    })
  }, [])

  useEffect(() => {
    refreshDates(month)
  }, [month, refreshDates])

  const updateSettings = useCallback((s: Partial<Settings>) => {
    setSettings((prev) => (prev ? { ...prev, ...s } : prev))
    window.diary.setSettings(s)
  }, [])

  const zoom = settings?.zoom
  const zoomRef = useRef(1)
  zoomRef.current = zoom ?? 1
  useEffect(() => {
    if (zoom) window.diary.setZoom(zoom)
  }, [zoom])
  useEffect(
    () =>
      window.diary.onZoomKey((step) => updateSettings({ zoom: nextZoom(zoomRef.current, step) })),
    [updateSettings],
  )

  useEffect(() => {
    if (!editor) return
    let cancelled = false
    editor.setEditable(false, false)
    ;(async () => {
      // Pending inserts and edits still belong to the previously loaded day.
      await editorInserts.idle()
      await autosaver.flush()
      const doc = await window.diary.getEntry(dayRequest.date)
      if (cancelled) return
      editor.commands.setContent(doc ?? '', { emitUpdate: false })
      loadedDate.current = dayRequest.date
      editor.setEditable(true, false)
    })()
    return () => {
      cancelled = true
    }
  }, [editor, dayRequest, autosaver])

  const lock = useMemo(
    () =>
      createLocker({
        idle: () => {
          editor?.setEditable(false, false)
          return editorInserts.idle()
        },
        flush: autosaver.flush,
        lock: async () => {
          editor?.commands.clearContent(false)
          await window.diary.lock()
        },
        onLocked,
      }),
    [autosaver, editor, onLocked],
  )

  const runImport = useCallback(
    async (paths: string[], onProgress: (done: number, total: number) => void) => {
      setImporting(true)
      await editorInserts.idle()
      await autosaver.flush()
      editor?.setEditable(false, false)
      try {
        await window.diary.backupNow('before-import')
        return await editorInserts.track(importFiles(paths, onProgress))
      } finally {
        setImporting(false)
        setDayRequest((r) => ({ ...r }))
        refreshDates(monthRef.current)
      }
    },
    [autosaver, editor, refreshDates],
  )

  const reloadAll = useCallback(async () => {
    const [p, s] = await Promise.all([window.diary.getProfile(), window.diary.getSettings()])
    setProfile(p)
    setSettings(s)
    setDayRequest((r) => ({ ...r }))
    refreshDates(monthRef.current)
  }, [refreshDates])

  const restoreVersion = useCallback(
    async (id: number) => {
      await editorInserts.idle()
      await autosaver.flush()
      editor?.setEditable(false, false)
      await window.diary.restoreVersion(id)
      await reloadAll()
    },
    [autosaver, editor, reloadAll],
  )

  const restoreBackup = useCallback(
    async (name: string) => {
      await editorInserts.idle()
      await autosaver.flush()
      editor?.setEditable(false, false)
      try {
        return await window.diary.restoreBackup(name)
      } finally {
        await reloadAll()
      }
    },
    [autosaver, editor, reloadAll],
  )

  useEffect(() => {
    window.diary.takeNotice().then(setNotice)
  }, [])

  const shareDay = useCallback(
    async (format: ShareFormat) => {
      // The file must contain what is on screen, including the last keystrokes.
      await editorInserts.idle()
      await autosaver.flush()
      return window.diary.shareEntry(selected, format)
    },
    [autosaver, selected],
  )

  const restartForUpdate = useCallback(async () => {
    await lock()
    await window.diary.installUpdate()
  }, [lock])

  useIdleLock(settings?.autoLockMinutes ?? 3, lock)
  useEffect(() => window.diary.onLockRequest(lock), [lock])

  const selectDay = (date: string): void => {
    setDayRequest({ date })
    setMonth(monthKey(date))
  }

  if (!profile || !settings || !editor) return null
  const title = formatDayTitle(selected)

  return (
    <div className="main">
      <aside className="sidebar">
        <div className="me">
          <Avatar name={profile.name} avatar={profile.avatar} small />
          <strong>{profile.name}</strong>
        </div>
        <input
          className="input search"
          type="search"
          placeholder="Пошук у записах"
          aria-label="Пошук у записах"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query.trim() ? (
          <SearchResults query={query} selected={selected} onOpen={selectDay} />
        ) : (
          <Calendar
            month={month}
            selected={selected}
            today={today}
            entryDates={entryDates}
            onSelect={selectDay}
            onMonth={setMonth}
          />
        )}
        <div className="side-foot">
          <UpdateBanner onRestart={restartForUpdate} />
          <div className="count">Записів за місяць: {entryDates.length}</div>
          <button type="button" className="nav-btn" onClick={() => setDialog('export')}>
            <DownloadIcon />
            Експорт у PDF / DOCX
          </button>
          <button type="button" className="nav-btn" onClick={() => setDialog('settings')}>
            <GearIcon />
            Налаштування
          </button>
          <button type="button" className="nav-btn" onClick={lock}>
            <LockIcon />
            Заблокувати
          </button>
        </div>
      </aside>

      <div className="page">
        {notice && (
          <div className="notice-bar" role="alert">
            {notice}
            <button type="button" className="btn ghost" onClick={() => setNotice(null)}>
              Зрозуміло
            </button>
          </div>
        )}
        <Toolbar editor={editor} saving={saving} disabled={importing} />
        <div className="sheet">
          <div className="sheet-inner">
            <div className="date-head">
              <span className="date-num">{title.day}</span>
              <span className="date-rest">{title.rest}</span>
              <span className="date-actions">
                {entryDates.includes(selected) && (
                  <button type="button" className="today-link" onClick={() => setDialog('share')}>
                    Поділитись
                  </button>
                )}
                <button type="button" className="today-link" onClick={() => setDialog('history')}>
                  Історія
                </button>
                {selected !== today && (
                  <button type="button" className="today-link" onClick={() => selectDay(today)}>
                    Сьогодні
                  </button>
                )}
              </span>
            </div>
            <div className={`font-${settings.diaryFont}`}>
              <EditorContent editor={editor} />
            </div>
            <OnThisDay date={selected} onOpen={selectDay} />
            {!importing && <ImageSizeBar editor={editor} />}
          </div>
        </div>
      </div>

      {viewing && <ImageViewer src={viewing} onClose={() => setViewing(null)} />}
      {dialog === 'share' && (
        <ShareDialog date={selected} onShare={shareDay} onClose={() => setDialog(null)} />
      )}
      {dialog === 'history' && (
        <HistoryDialog date={selected} onRestore={restoreVersion} onClose={() => setDialog(null)} />
      )}
      {dialog === 'export' && (
        <ExportDialog
          today={today}
          defaultColumns={settings.exportColumns}
          onClose={() => {
            setDialog(null)
            window.diary.getSettings().then(setSettings)
          }}
        />
      )}
      {dialog === 'settings' && (
        <SettingsDialog
          profile={profile}
          settings={settings}
          onProfile={(p) => {
            setProfile(p)
            window.diary.setProfile(p)
          }}
          onSettings={updateSettings}
          onClose={() => setDialog(null)}
          importing={importing}
          runImport={runImport}
          restoreBackup={restoreBackup}
        />
      )}
    </div>
  )
}
