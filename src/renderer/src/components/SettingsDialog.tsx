import { type FormEvent, useEffect, useState } from 'react'
import type { DiaryFont, Profile, Settings, UpdateState } from '../../../shared/types'
import { MAX_ZOOM, MIN_ZOOM, nextZoom } from '../../../shared/zoom'
import { useUpdateState } from '../hooks/useUpdateState'
import type { ImportResult } from '../import/runImport'
import { MIN_PASSWORD } from '../screens/Setup'
import { AvatarPicker } from './AvatarPicker'
import { BackupsSection } from './BackupsSection'
import { ImportSection } from './ImportSection'
import { RecoverySection } from './RecoverySection'

type Props = {
  profile: Profile
  settings: Settings
  onProfile: (p: Profile) => void
  onSettings: (s: Partial<Settings>) => void
  onClose: () => void
  importing: boolean
  restoreBackup: (name: string) => Promise<boolean>
  runImport: (
    paths: string[],
    onProgress: (done: number, total: number) => void,
  ) => Promise<ImportResult>
}

function updateText(u: UpdateState): string {
  switch (u.kind) {
    case 'checking':
      return 'Перевіряю…'
    case 'latest':
      return 'У вас остання версія'
    case 'available':
      return `Доступна версія ${u.version}`
    case 'downloading':
      return `Завантажую версію ${u.version}…`
    case 'ready':
      return `Версію ${u.version} завантажено, встановиться після перезапуску`
    case 'error':
      return 'Не вдалося перевірити оновлення'
    default:
      return ''
  }
}

const FONTS: { value: DiaryFont; label: string }[] = [
  { value: 'script', label: 'Рукописний' },
  { value: 'book', label: 'Книжковий' },
]

const clampMinutes = (n: number): number => Math.min(60, Math.max(1, Math.round(n) || 1))

export function SettingsDialog({
  profile,
  settings,
  onProfile,
  onSettings,
  onClose,
  importing,
  runImport,
  restoreBackup,
}: Props) {
  const update = useUpdateState()
  const [version, setVersion] = useState('')
  const [name, setName] = useState(profile.name)
  const [minutes, setMinutes] = useState(String(settings.autoLockMinutes))
  const [touch, setTouch] = useState<{ available: boolean; enabled: boolean } | null>(null)
  const [screenLockWatched, setScreenLockWatched] = useState(true)
  const [pw, setPw] = useState({ current: '', next: '', repeat: '' })
  const [pwMessage, setPwMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    window.diary.getStatus().then((s) => {
      setTouch({ available: s.touchIdAvailable, enabled: s.touchIdEnabled })
      setScreenLockWatched(s.screenLockWatched)
      setVersion(s.version)
    })
  }, [])

  const saveName = (): void => {
    if (name.trim() && name.trim() !== profile.name) onProfile({ ...profile, name: name.trim() })
  }

  const saveMinutes = (value: number): void => {
    const clamped = clampMinutes(value)
    setMinutes(String(clamped))
    onSettings({ autoLockMinutes: clamped })
  }

  const toggleTouch = async (enabled: boolean): Promise<void> => {
    await window.diary.setTouchId(enabled)
    setTouch((t) => (t ? { ...t, enabled } : t))
  }

  const changePassword = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (pw.next.length < MIN_PASSWORD)
      return setPwMessage({ ok: false, text: 'Новий пароль має бути щонайменше 6 символів.' })
    if (pw.next !== pw.repeat) return setPwMessage({ ok: false, text: 'Паролі не збігаються.' })
    const ok = await window.diary.changePassword(pw.current, pw.next)
    if (!ok) return setPwMessage({ ok: false, text: 'Невірний поточний пароль.' })
    setPw({ current: '', next: '', repeat: '' })
    setPwMessage({ ok: true, text: 'Пароль змінено.' })
  }

  return (
    <div className="scrim">
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <h2 id="settings-title">Налаштування</h2>

        <h3>Профіль</h3>
        <div className="field">
          <label htmlFor="settings-name">Ім'я</label>
          <input
            id="settings-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={saveName}
          />
        </div>
        <div className="field">
          <span className="label">Аватар</span>
          <AvatarPicker
            name={name}
            value={profile.avatar}
            onChange={(avatar) =>
              onProfile({ ...profile, name: name.trim() || profile.name, avatar })
            }
          />
        </div>

        <h3>Записи</h3>
        <div className="row">
          <div>Шрифт записів</div>
          <div className="seg" style={{ margin: 0 }}>
            {FONTS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={settings.diaryFont === f.value}
                onClick={() => onSettings({ diaryFont: f.value })}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="row">
          <div>
            Масштаб
            <small>Також Ctrl + і Ctrl − (на Mac ⌘ + і ⌘ −)</small>
          </div>
          <div className="stepper">
            <button
              type="button"
              className="icon-btn"
              aria-label="Зменшити"
              disabled={settings.zoom <= MIN_ZOOM}
              onClick={() => onSettings({ zoom: nextZoom(settings.zoom, 'out') })}
            >
              −
            </button>
            <span className="zoom-value">{Math.round(settings.zoom * 100)}%</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Збільшити"
              disabled={settings.zoom >= MAX_ZOOM}
              onClick={() => onSettings({ zoom: nextZoom(settings.zoom, 'in') })}
            >
              +
            </button>
          </div>
        </div>
        <div className="row">
          <div>
            Перевірка правопису
            <small>Українська, без інтернету. Варіанти — правою кнопкою миші</small>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              aria-label="Перевірка правопису"
              checked={settings.spellcheck}
              onChange={(e) => onSettings({ spellcheck: e.target.checked })}
            />
            <span />
          </label>
        </div>

        <h3>Безпека</h3>
        <div className="row">
          <div>
            Блокувати після бездіяльності
            <small>Від 1 до 60 хвилин</small>
          </div>
          <div className="stepper">
            <button
              type="button"
              className="icon-btn"
              aria-label="Менше"
              onClick={() => saveMinutes(Number(minutes) - 1)}
            >
              −
            </button>
            <input
              className="input"
              type="number"
              min={1}
              max={60}
              aria-label="Хвилин"
              value={minutes}
              onChange={(e) => {
                setMinutes(e.target.value)
                const n = Number(e.target.value)
                if (Number.isInteger(n) && n >= 1 && n <= 60) onSettings({ autoLockMinutes: n })
              }}
              onBlur={() => saveMinutes(Number(minutes))}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label="Більше"
              onClick={() => saveMinutes(Number(minutes) + 1)}
            >
              +
            </button>
            <span>хв</span>
          </div>
        </div>
        <div className="row">
          {screenLockWatched ? (
            <div>
              Блокувати разом з екраном комп'ютера
              <small>А також коли комп'ютер засинає</small>
            </div>
          ) : (
            <div>
              Блокувати, коли комп'ютер засинає
              <small>Блокування екрана не відстежується: потрібен dbus-monitor</small>
            </div>
          )}
          <span className="optional">Завжди</span>
        </div>
        {touch?.available && (
          <div className="row">
            <div>Вхід з Touch ID</div>
            <label className="toggle">
              <input
                type="checkbox"
                aria-label="Вхід з Touch ID"
                checked={touch.enabled}
                onChange={(e) => toggleTouch(e.target.checked)}
              />
              <span />
            </label>
          </div>
        )}

        <h3>Змінити пароль</h3>
        <form className="pw-change" onSubmit={changePassword}>
          <input
            className="input"
            type="password"
            placeholder="Поточний пароль"
            aria-label="Поточний пароль"
            value={pw.current}
            onChange={(e) => setPw({ ...pw, current: e.target.value })}
          />
          <input
            className="input"
            type="password"
            placeholder="Новий пароль"
            aria-label="Новий пароль"
            value={pw.next}
            onChange={(e) => setPw({ ...pw, next: e.target.value })}
          />
          <input
            className="input"
            type="password"
            placeholder="Повторіть новий пароль"
            aria-label="Повторіть новий пароль"
            value={pw.repeat}
            onChange={(e) => setPw({ ...pw, repeat: e.target.value })}
          />
          <div>
            <button className="btn ghost" type="submit" disabled={!pw.current || !pw.next}>
              Змінити пароль
            </button>
          </div>
          {pwMessage && <p className={pwMessage.ok ? 'success' : 'error'}>{pwMessage.text}</p>}
        </form>

        <h3>Код відновлення</h3>
        <RecoverySection />

        <h3>Резервні копії</h3>
        <BackupsSection restoreBackup={restoreBackup} />

        <h3>Перенесення з Word</h3>
        <ImportSection importing={importing} runImport={runImport} />

        <h3>Версія</h3>
        <div className="row">
          <div>
            Тайнопис {version}
            <small>{updateText(update)}</small>
          </div>
          <button
            type="button"
            className="btn ghost"
            disabled={update.kind === 'checking' || update.kind === 'downloading'}
            onClick={() => window.diary.checkForUpdates()}
          >
            Перевірити оновлення
          </button>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn"
            disabled={importing}
            onClick={() => {
              saveName()
              onClose()
            }}
          >
            Готово
          </button>
        </div>
      </div>
    </div>
  )
}
