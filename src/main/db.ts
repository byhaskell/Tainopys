import type Database from 'better-sqlite3-multiple-ciphers'
import { isEmptyDoc } from '../shared/doc'
import type {
  DocJson,
  DocNode,
  EntryRow,
  EntryText,
  Profile,
  Settings,
  VersionInfo,
} from '../shared/types'

export type Db = Database.Database

// Append-only: each release that changes the schema adds a step; installed diaries run the missing ones.
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS profile (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     name TEXT NOT NULL DEFAULT '',
     avatar TEXT
   );
   CREATE TABLE IF NOT EXISTS settings (
     id INTEGER PRIMARY KEY CHECK (id = 1),
     auto_lock_minutes INTEGER NOT NULL DEFAULT 3,
     diary_font TEXT NOT NULL DEFAULT 'script',
     export_columns INTEGER NOT NULL DEFAULT 3
   );
   CREATE TABLE IF NOT EXISTS entries (
     date TEXT PRIMARY KEY,
     content TEXT NOT NULL,
     updated_at TEXT NOT NULL
   );
   INSERT OR IGNORE INTO profile (id) VALUES (1);
   INSERT OR IGNORE INTO settings (id) VALUES (1);`,
  `CREATE TABLE entry_versions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     date TEXT NOT NULL,
     content TEXT NOT NULL,
     saved_at TEXT NOT NULL,
     weight INTEGER NOT NULL DEFAULT 0
   );
   CREATE INDEX entry_versions_by_date ON entry_versions (date, saved_at);`,
  `ALTER TABLE settings ADD COLUMN spellcheck INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE settings ADD COLUMN zoom REAL NOT NULL DEFAULT 1;`,
]

export function needsMigration(db: Db): boolean {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current >= MIGRATIONS.length) return false
  if (current > 0) return true
  // Databases written before user_version existed already hold entries.
  return (
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'entries'").get() !==
    undefined
  )
}

export function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number
  if (current >= MIGRATIONS.length) return
  db.transaction(() => {
    for (let version = current; version < MIGRATIONS.length; version++) {
      db.exec(MIGRATIONS[version])
    }
    db.pragma(`user_version = ${MIGRATIONS.length}`)
  })()
}

export function getProfile(db: Db): Profile {
  const row = db.prepare('SELECT name, avatar FROM profile WHERE id = 1').get() as {
    name: string
    avatar: string | null
  }
  return { name: row.name, avatar: row.avatar ? JSON.parse(row.avatar) : null }
}

export function setProfile(db: Db, p: Profile): void {
  db.prepare('UPDATE profile SET name = ?, avatar = ? WHERE id = 1').run(
    p.name,
    p.avatar ? JSON.stringify(p.avatar) : null,
  )
}

export function getSettings(db: Db): Settings {
  const row = db
    .prepare(
      'SELECT auto_lock_minutes AS autoLockMinutes, diary_font AS diaryFont, export_columns AS exportColumns, spellcheck, zoom FROM settings WHERE id = 1',
    )
    .get() as Omit<Settings, 'spellcheck'> & { spellcheck: number }
  return { ...row, spellcheck: row.spellcheck === 1 }
}

export function setSettings(db: Db, s: Partial<Settings>): void {
  const next = { ...getSettings(db), ...s }
  db.prepare(
    'UPDATE settings SET auto_lock_minutes = ?, diary_font = ?, export_columns = ?, spellcheck = ?, zoom = ? WHERE id = 1',
  ).run(
    next.autoLockMinutes,
    next.diaryFont,
    next.exportColumns,
    next.spellcheck ? 1 : 0,
    next.zoom,
  )
}

// The text of each entry, read inside SQLite so the images in the JSON are never copied out.
const ENTRY_TEXTS = `SELECT date, group_concat(t.value, ' ') AS text
  FROM entries, json_tree(entries.content) AS t
  WHERE t.key = 'text' AND t.type = 'text'`

export function searchEntries(db: Db, query: string): EntryText[] {
  const needle = query.trim().toLocaleLowerCase('uk')
  if (!needle) return []
  const rows = db.prepare(`${ENTRY_TEXTS} GROUP BY date ORDER BY date DESC`).all() as EntryText[]
  return rows.filter((r) => r.text.toLocaleLowerCase('uk').includes(needle))
}

export function entriesOnThisDay(db: Db, date: string): EntryText[] {
  return db
    .prepare(
      `${ENTRY_TEXTS} AND substr(date, 5) = substr(?, 5) AND date < ? GROUP BY date ORDER BY date DESC`,
    )
    .all(date, date) as EntryText[]
}

export function listEntryDates(db: Db, month: string): string[] {
  const rows = db
    .prepare("SELECT date FROM entries WHERE date LIKE ? || '-%' ORDER BY date")
    .all(month) as { date: string }[]
  return rows.map((r) => r.date)
}

export function listEntryMonths(db: Db): string[] {
  const rows = db
    .prepare('SELECT DISTINCT substr(date, 1, 7) AS month FROM entries ORDER BY month')
    .all() as { month: string }[]
  return rows.map((r) => r.month)
}

export function getEntry(db: Db, date: string): DocJson | null {
  const row = db.prepare('SELECT content FROM entries WHERE date = ?').get(date) as
    | { content: string }
    | undefined
  return row ? JSON.parse(row.content) : null
}

const MAX_VERSIONS_PER_DAY = 30
const SNAPSHOT_EVERY_MS = 10 * 60_000
const QUIET_LOSS_MS = 2 * 60_000
const BIG_LOSS = 20
const IMAGE_WEIGHT = 200

function textOf(node: DocNode): string {
  return (node.text ?? '') + (node.content ?? []).map(textOf).join(node.content ? ' ' : '')
}

function countImages(node: DocNode): number {
  return (
    (node.type === 'image' ? 1 : 0) + (node.content ?? []).reduce((n, c) => n + countImages(c), 0)
  )
}

function weight(doc: DocJson | null): number {
  const nodes = doc?.content ?? []
  return nodes.reduce(
    (n, node) => n + textOf(node).trim().length + countImages(node) * IMAGE_WEIGHT,
    0,
  )
}

function plainText(doc: DocJson | null): string {
  return (doc?.content ?? []).map(textOf).join('\n')
}

// Characters removed or overwritten, not the net change: replacing text with an equally long
// one (a paste over a selection, a mangled encoding) counts as losing all of it.
function removedChars(before: DocJson, after: DocJson | null): number {
  const a = plainText(before)
  const b = plainText(after)
  let prefix = 0
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++
  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  )
    suffix++
  return a.length - prefix - suffix
}

function lastVersionAt(db: Db, date: string): number | null {
  const row = db
    .prepare('SELECT saved_at FROM entry_versions WHERE date = ? ORDER BY id DESC LIMIT 1')
    .get(date) as { saved_at: string } | undefined
  return row ? Date.parse(row.saved_at) : null
}

function keepVersion(db: Db, date: string, doc: DocJson, now: Date): void {
  db.prepare(
    'INSERT INTO entry_versions (date, content, saved_at, weight) VALUES (?, ?, ?, ?)',
  ).run(date, JSON.stringify(doc), now.toISOString(), weight(doc))
  // Trimming keeps the newest versions plus the day's first and fullest ones, so a day erased
  // step by step can always be brought back whole.
  const rows = db
    .prepare('SELECT id, weight FROM entry_versions WHERE date = ? ORDER BY id DESC')
    .all(date) as { id: number; weight: number }[]
  if (rows.length <= MAX_VERSIONS_PER_DAY) return
  const keep = new Set(rows.slice(0, MAX_VERSIONS_PER_DAY).map((r) => r.id))
  keep.add(rows[rows.length - 1].id)
  keep.add(rows.reduce((max, r) => (r.weight > max.weight ? r : max)).id)
  const drop = db.prepare('DELETE FROM entry_versions WHERE id = ?')
  for (const r of rows) if (!keep.has(r.id)) drop.run(r.id)
}

// Text a person or a buggy script removes must stay recoverable: any loss keeps the previous
// state, except small corrections right after a snapshot; ongoing work is snapshotted too.
function shouldKeepVersion(
  db: Db,
  date: string,
  before: DocJson,
  after: DocJson | null,
  now: Date,
): boolean {
  const last = lastVersionAt(db, date)
  const sinceLast = last === null ? Number.POSITIVE_INFINITY : now.getTime() - last
  const removed = removedChars(before, after)
  const imageLost =
    countImages({ type: 'doc', content: after?.content }) <
    countImages({ type: 'doc', content: before.content })
  if (after === null || imageLost || removed >= BIG_LOSS) return true
  if (removed > 0) return sinceLast >= QUIET_LOSS_MS
  return sinceLast >= SNAPSHOT_EVERY_MS
}

function writeEntry(db: Db, date: string, doc: DocJson | null, now: Date): void {
  if (!doc) {
    db.prepare('DELETE FROM entries WHERE date = ?').run(date)
    return
  }
  db.prepare(
    `INSERT INTO entries (date, content, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at`,
  ).run(date, JSON.stringify(doc), now.toISOString())
}

export function saveEntry(db: Db, date: string, doc: DocJson | null, now = new Date()): void {
  const next = isEmptyDoc(doc) ? null : doc
  db.transaction(() => {
    const before = getEntry(db, date)
    if (before && JSON.stringify(before) !== JSON.stringify(next)) {
      if (shouldKeepVersion(db, date, before, next, now)) keepVersion(db, date, before, now)
    }
    writeEntry(db, date, next, now)
  })()
}

export function listVersions(db: Db, date: string): VersionInfo[] {
  const rows = db
    .prepare('SELECT id, content, saved_at FROM entry_versions WHERE date = ? ORDER BY id DESC')
    .all(date) as { id: number; content: string; saved_at: string }[]
  return rows.map((r) => {
    const doc = JSON.parse(r.content) as DocJson
    const text = (doc.content ?? []).map(textOf).join(' ').replace(/\s+/g, ' ').trim()
    return { id: r.id, savedAt: r.saved_at, preview: text.slice(0, 120) }
  })
}

export function getVersion(db: Db, id: number): DocJson | null {
  const row = db.prepare('SELECT content FROM entry_versions WHERE id = ?').get(id) as
    | { content: string }
    | undefined
  return row ? JSON.parse(row.content) : null
}

export function restoreVersion(db: Db, id: number, now = new Date()): string | null {
  const row = db.prepare('SELECT date, content FROM entry_versions WHERE id = ?').get(id) as
    | { date: string; content: string }
    | undefined
  if (!row) return null
  db.transaction(() => {
    const current = getEntry(db, row.date)
    if (current && JSON.stringify(current) !== row.content) keepVersion(db, row.date, current, now)
    writeEntry(db, row.date, JSON.parse(row.content), now)
  })()
  return row.date
}

export function getEntriesBetween(db: Db, from: string, to: string): EntryRow[] {
  const rows = db
    .prepare('SELECT date, content FROM entries WHERE date BETWEEN ? AND ? ORDER BY date')
    .all(from, to) as { date: string; content: string }[]
  return rows.map((r) => ({ date: r.date, content: JSON.parse(r.content) }))
}
