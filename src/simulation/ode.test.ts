import { describe, expect, it } from 'vitest'
import { hill, updateQ } from './ode'

describe('ode helpers', () => {
  it('returns 0.5 when A equals theta and n is 1', () => {
    expect(hill(1, 1, 1)).toBeCloseTo(0.5)
  })

  it('keeps Q within bounds', () => {
    expect(updateQ(10, 2, 0.1, 0.35, 4, 6)).toBeLessThanOrEqual(1)
  })
})
