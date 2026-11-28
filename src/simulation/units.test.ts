import { describe, expect, it } from 'vitest'
import { formatModelTime } from './units'

describe('units', () => {
  it('formats model time units directly', () => {
    expect(formatModelTime(1)).toBe('1.0 tu')
    expect(formatModelTime(60)).toBe('60.0 tu')
    expect(formatModelTime(Number.NaN)).toBe('-')
  })
})
