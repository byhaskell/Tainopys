import { useEffect, useState } from 'react'
import { formatExportDate } from '../../../shared/dates'
import { snippet } from '../../../shared/search'
import type { EntryText } from '../../../shared/types'

type Props = { query: string; selected: string; onOpen: (date: string) => void }

export function SearchResults({ query, selected, onOpen }: Props): React.JSX.Element {
  const [hits, setHits] = useState<EntryText[] | null>(null)

  useEffect(() => {
    let cancelled = false
    // Waits for a pause in typing instead of reading every entry on each key.
    const timer = setTimeout(async () => {
      const found = await window.diary.searchEntries(query)
      if (!cancelled) setHits(found)
    }, 250)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query])

  if (!hits) return <div className="search-note">Шукаю…</div>
  if (!hits.length) return <div className="search-note">Нічого не знайдено</div>
  return (
    <div className="search-results">
      <div className="search-note">Знайдено днів: {hits.length}</div>
      {hits.map((hit) => {
        const s = snippet(hit.text, query, 50)
        return (
          <button
            key={hit.date}
            type="button"
            className={hit.date === selected ? 'search-hit on' : 'search-hit'}
            onClick={() => onOpen(hit.date)}
          >
            <strong>{formatExportDate(hit.date)}</strong>
            <span>
              {s.before}
              <mark>{s.match}</mark>
              {s.after}
            </span>
          </button>
        )
      })}
    </div>
  )
}
