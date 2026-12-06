import { describe, expect, it } from 'vitest'
import { nextZoom } from './zoom'

describe('nextZoom', () => {
  it('steps by 10% and resets to 100%', () => {
    expect(nextZoom(1, 'in')).toBe(1.1)
    expect(nextZoom(1.1, 'out')).toBe(1)
    expect(nextZoom(1.7, 'reset')).toBe(1)
  })

  it('stays between 80% and 200%', () => {
    expect(nextZoom(0.8, 'out')).toBe(0.8)
    expect(nextZoom(2, 'in')).toBe(2)
  })
})
