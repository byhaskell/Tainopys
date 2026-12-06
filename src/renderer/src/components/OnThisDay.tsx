import { useEffect, useState } from 'react'
import { snippet } from '../../../shared/search'
import type { EntryText } from '../../../shared/types'

type Props = { date: string; onOpen: (date: string) => void }

export function OnThisDay({ date, onOpen }: Props): React.JSX.Element | null {
  const [days, setDays] = useState<EntryText[]>([])

  useEffect(() => {
    let cancelled = false
    window.diary.entriesOnThisDay(date).then((found) => {
      if (!cancelled) setDays(found)
    })
    return () => {
      cancelled = true
    }
  }, [date])

  if (!days.length) return null
  return (
    <section className="on-this-day">
      <h3 className="otd-title">Цього дня раніше</h3>
      {days.map((day) => (
        <button key={day.date} type="button" className="otd-item" onClick={() => onOpen(day.date)}>
          <strong>{day.date.slice(0, 4)}</strong>
          <span>{snippet(day.text, '', 160).before}</span>
        </button>
      ))}
    </section>
  )
}
