import Database from 'better-sqlite3-multiple-ciphers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { DocJson } from '../shared/types'
import {
  type Db,
  entriesOnThisDay,
  getEntriesBetween,
  getEntry,
  getProfile,
  getSettings,
  getVersion,
  listEntryDates,
  listEntryMonths,
  listVersions,
  migrate,
  needsMigration,
  restoreVersion,
  saveEntry,
  searchEntries,
  setProfile,
  setSettings,
} from './db'

const doc = (text: string): DocJson => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
})

let db: Db

beforeEach(() => {
  db = new Database(':memory:')
  migrate(db)
})

describe('db', () => {
  it('returns default profile and settings', () => {
    expect(getProfile(db)).toEqual({ name: '', avatar: null })
    expect(getSettings(db)).toEqual({
      autoLockMinutes: 3,
      diaryFont: 'script',
      exportColumns: 3,
      spellcheck: false,
      zoom: 1,
    })
  })

  it('stores profile and partial settings', () => {
    setProfile(db, { name: 'Ірина', avatar: { color: '#2F6B55' } })
    setSettings(db, { autoLockMinutes: 10, spellcheck: true, zoom: 1.2 })
    expect(getProfile(db)).toEqual({ name: 'Ірина', avatar: { color: '#2F6B55' } })
    expect(getSettings(db)).toEqual({
      autoLockMinutes: 10,
      diaryFont: 'script',
      exportColumns: 3,
      spellcheck: true,
      zoom: 1.2,
    })
  })

  it('deletes the entry when saved empty', () => {
    saveEntry(db, '2026-11-28', doc('день'))
    saveEntry(db, '2026-11-28', { type: 'doc', content: [{ type: 'paragraph' }] })
    expect(getEntry(db, '2026-11-28')).toBeNull()
    saveEntry(db, '2026-11-27', doc('день'))
    saveEntry(db, '2026-11-27', null)
    expect(getEntry(db, '2026-11-27')).toBeNull()
  })

  it('lists entry dates of one month and distinct sorted months', () => {
    saveEntry(db, '2026-12-01', doc('a'))
    saveEntry(db, '2026-11-28', doc('b'))
    saveEntry(db, '2026-11-03', doc('c'))
    saveEntry(db, '2026-10-31', doc('d'))
    expect(listEntryDates(db, '2026-11')).toEqual(['2026-11-03', '2026-11-28'])
    expect(listEntryMonths(db)).toEqual(['2026-10', '2026-11', '2026-12'])
  })

  it('returns entries between dates inclusive and sorted', () => {
    saveEntry(db, '2026-11-30', doc('c'))
    saveEntry(db, '2026-11-01', doc('a'))
    saveEntry(db, '2026-11-15', doc('b'))
    saveEntry(db, '2026-12-01', doc('d'))
    const rows = getEntriesBetween(db, '2026-11-01', '2026-11-30')
    expect(rows.map((r) => r.date)).toEqual(['2026-11-01', '2026-11-15', '2026-11-30'])
    expect(rows[0].content).toEqual(doc('a'))
  })
})

describe('search', () => {
  const twoParagraphs = (a: string, b: string): DocJson => ({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: a }] },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: b, marks: [{ type: 'highlight', attrs: { color: 'yellow' } }] },
        ],
      },
    ],
  })

  it('finds words in any case across paragraphs and marks, newest first', () => {
    saveEntry(db, '2025-07-10', doc('Поїхали на Море.'))
    saveEntry(db, '2026-08-01', twoParagraphs('Ранок.', 'Знову море!'))
    saveEntry(db, '2026-08-02', doc('Гори'))
    expect(searchEntries(db, 'море')).toEqual([
      { date: '2026-08-01', text: 'Ранок. Знову море!' },
      { date: '2025-07-10', text: 'Поїхали на Море.' },
    ])
  })

  it('does not match image data or attributes', () => {
    saveEntry(db, '2026-08-01', {
      type: 'doc',
      content: [{ type: 'image', attrs: { src: 'data:image/png;base64,yellow' } }],
    })
    saveEntry(db, '2026-08-02', doc('інше'))
    expect(searchEntries(db, 'yellow')).toEqual([])
  })

  it('ignores an empty query', () => {
    saveEntry(db, '2026-08-01', doc('текст'))
    expect(searchEntries(db, '  ')).toEqual([])
  })
})

describe('on this day', () => {
  it('returns the same day of earlier years, newest first', () => {
    saveEntry(db, '2024-12-06', doc('два роки тому'))
    saveEntry(db, '2025-12-06', doc('рік тому'))
    saveEntry(db, '2025-12-07', doc('інший день'))
    saveEntry(db, '2026-12-06', doc('сьогодні'))
    expect(entriesOnThisDay(db, '2026-12-06')).toEqual([
      { date: '2025-12-06', text: 'рік тому' },
      { date: '2024-12-06', text: 'два роки тому' },
    ])
  })
})

describe('migrations', () => {
  it('records the schema version so later releases know what to upgrade', () => {
    expect(db.pragma('user_version', { simple: true })).toBe(3)
  })

  it('upgrades a database created before versioning without losing entries', () => {
    const old = new Database(':memory:')
    old.exec(`CREATE TABLE entries (date TEXT PRIMARY KEY, content TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO entries VALUES ('2026-11-01', '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"старе"}]}]}', 'x');`)
    migrate(old)
    expect(old.pragma('user_version', { simple: true })).toBe(3)
    expect(getEntry(old, '2026-11-01')).toEqual(doc('старе'))
    expect(getSettings(old).autoLockMinutes).toBe(3)
  })
})

describe('migrations from a newer release', () => {
  it('leaves a newer schema version untouched', () => {
    const newer = new Database(':memory:')
    migrate(newer)
    newer.pragma('user_version = 7')
    migrate(newer)
    expect(newer.pragma('user_version', { simple: true })).toBe(7)
  })
})

describe('day history', () => {
  const at = (iso: string) => new Date(iso)
  const long = (n: number) => doc('x'.repeat(n))

  it('keeps the previous text before a save that removes a lot of it', () => {
    saveEntry(db, '2026-11-28', long(500), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', long(10), at('2026-11-28T10:00:05'))
    const versions = listVersions(db, '2026-11-28')
    expect(versions).toHaveLength(1)
    expect(getVersion(db, versions[0].id)).toEqual(long(500))
  })

  it('keeps the day before it is emptied, even though the entry row is removed', () => {
    saveEntry(db, '2026-11-28', doc('усе написане'), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', null, at('2026-11-28T10:00:01'))
    expect(getEntry(db, '2026-11-28')).toBeNull()
    expect(getVersion(db, listVersions(db, '2026-11-28')[0].id)).toEqual(doc('усе написане'))
  })

  it('keeps the previous state before an image disappears', () => {
    const withImage: DocJson = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { src: 'data:image/jpeg;base64,AA', size: 25 } },
        ...(doc('a').content ?? []),
      ],
    }
    saveEntry(db, '2026-11-28', withImage, at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', doc('a'), at('2026-11-28T10:00:02'))
    expect(listVersions(db, '2026-11-28')).toHaveLength(1)
  })

  it('does not create a version for every small correction', () => {
    saveEntry(db, '2026-11-28', long(500), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', long(498), at('2026-11-28T10:00:02'))
    saveEntry(db, '2026-11-28', long(496), at('2026-11-28T10:00:04'))
    saveEntry(db, '2026-11-28', long(510), at('2026-11-28T10:00:06'))
    expect(listVersions(db, '2026-11-28')).toHaveLength(1)
  })

  it('takes a snapshot of ongoing work every ten minutes', () => {
    saveEntry(db, '2026-11-28', long(100), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', long(120), at('2026-11-28T10:05:00'))
    saveEntry(db, '2026-11-28', long(140), at('2026-11-28T10:10:01'))
    expect(listVersions(db, '2026-11-28')).toHaveLength(1)
  })

  it('restores a version and keeps the replaced text as a version too', () => {
    saveEntry(db, '2026-11-28', long(500), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', doc('зіпсовано'), at('2026-11-28T10:00:05'))
    const [good] = listVersions(db, '2026-11-28')
    restoreVersion(db, good.id, at('2026-11-28T10:01:00'))
    expect(getEntry(db, '2026-11-28')).toEqual(long(500))
    const texts = listVersions(db, '2026-11-28').map((v) => getVersion(db, v.id))
    expect(texts).toContainEqual(doc('зіпсовано'))
  })

  it('lists newest first with a short preview', () => {
    saveEntry(db, '2026-11-28', doc('перший варіант тексту'), at('2026-11-28T10:00:00'))
    saveEntry(db, '2026-11-28', null, at('2026-11-28T10:00:01'))
    expect(listVersions(db, '2026-11-28')[0]).toMatchObject({
      savedAt: at('2026-11-28T10:00:01').toISOString(),
      preview: 'перший варіант тексту',
    })
  })

  it('keeps 30 recent versions plus the first and the fullest of the day', () => {
    for (let i = 0; i < 40; i++) {
      saveEntry(db, '2026-11-28', long(500), at(`2026-11-28T10:${String(i).padStart(2, '0')}:00`))
      saveEntry(db, '2026-11-28', doc('x'), at(`2026-11-28T10:${String(i).padStart(2, '0')}:01`))
    }
    expect(listVersions(db, '2026-11-28').length).toBeLessThanOrEqual(32)
  })
})

describe('day history against silent replacement', () => {
  const at = (iso: string) => new Date(iso)

  it('keeps a version when text is replaced by text of the same length', () => {
    saveEntry(db, '2026-11-28', doc('a'.repeat(40)), at('2026-11-28T10:00:00'))
    saveEntry(
      db,
      '2026-11-28',
      doc('Справжній текст, який пишу вже годину!!'),
      at('2026-11-28T10:09:00'),
    )
    saveEntry(db, '2026-11-28', doc('?'.repeat(39)), at('2026-11-28T10:09:30'))
    const texts = listVersions(db, '2026-11-28').map((v) => getVersion(db, v.id))
    expect(texts).toContainEqual(doc('Справжній текст, який пишу вже годину!!'))
  })

  it('keeps the first and the fullest version of the day when trimming to 30', () => {
    const sentence = (i: number) => `Речення номер ${i} достатньо довге. `
    const full = Array.from({ length: 35 }, (_, i) => sentence(i)).join('')
    saveEntry(db, '2026-11-28', doc(full), at('2026-11-28T09:00:00'))
    for (let i = 1; i <= 35; i++) {
      const left = Array.from({ length: 35 - i }, (_, j) => sentence(j)).join('')
      saveEntry(db, '2026-11-28', doc(left), at(`2026-11-28T10:${String(i).padStart(2, '0')}:00`))
    }
    const texts = listVersions(db, '2026-11-28').map((v) => getVersion(db, v.id))
    expect(texts).toContainEqual(doc(full))
  })
})

describe('needsMigration', () => {
  it('backs up databases created before schema versioning', () => {
    const old = new Database(':memory:')
    old.exec(
      'CREATE TABLE entries (date TEXT PRIMARY KEY, content TEXT NOT NULL, updated_at TEXT NOT NULL)',
    )
    expect(needsMigration(old)).toBe(true)
    expect(needsMigration(new Database(':memory:'))).toBe(false)
  })
})
