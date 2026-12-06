export type Snippet = { before: string; match: string; after: string }

export function snippet(text: string, query: string, radius: number): Snippet {
  const needle = query.trim().toLocaleLowerCase('uk')
  const at = needle ? text.toLocaleLowerCase('uk').indexOf(needle) : -1
  if (at < 0) {
    const head = text.length > radius ? `${text.slice(0, radius).trimEnd()}…` : text
    return { before: head, match: '', after: '' }
  }
  const end = at + needle.length
  const from = Math.max(0, at - radius)
  const to = Math.min(text.length, end + radius)
  return {
    before: from > 0 ? `…${text.slice(from, at).trimStart()}` : text.slice(0, at),
    match: text.slice(at, end),
    after: to < text.length ? `${text.slice(end, to).trimEnd()}…` : text.slice(end),
  }
}
