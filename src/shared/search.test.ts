import { describe, expect, it } from 'vitest'
import { snippet } from './search'

describe('snippet', () => {
  it('cuts the text around the first match in any case', () => {
    const text = `${'а'.repeat(100)} Поїхали на Море разом ${'б'.repeat(100)}`
    expect(snippet(text, 'море', 12)).toEqual({
      before: '…Поїхали на ',
      match: 'Море',
      after: ' разом ббббб…',
    })
  })

  it('keeps short texts whole', () => {
    expect(snippet('Знову море!', 'море', 40)).toEqual({
      before: 'Знову ',
      match: 'море',
      after: '!',
    })
  })

  it('without a query shows the beginning of the text', () => {
    expect(snippet('Ранок був довгий', '', 6)).toEqual({ before: 'Ранок…', match: '', after: '' })
  })
})
