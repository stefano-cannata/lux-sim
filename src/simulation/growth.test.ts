import { describe, expect, it } from 'vitest'
import { stepGrowth } from './growth'

function runSteps(
  initial: Float32Array,
  size: number,
  mu: number,
  K: number,
  DB: number,
  dt: number,
  dx: number,
  steps: number,
): Float32Array {
  const B = new Float32Array(initial)
  const scratchB = new Float32Array(initial.length)
  for (let i = 0; i < steps; i += 1) {
    stepGrowth(B, scratchB, size, mu, K, DB, dx, dt)
  }
  return B
}

describe('stepGrowth', () => {
  describe('logistic-only (DB = 0)', () => {
    it('grows a sub-capacity value monotonically toward K', () => {
      const size = 1
      const B = new Float32Array([0.1])
      const result = runSteps(B, size, 0.5, 1.0, 0, 0.1, 1.0, 200)

      expect(result[0]).toBeGreaterThan(0.1)
      expect(result[0]).toBeLessThanOrEqual(1.0)
      expect(result[0]).toBeCloseTo(1.0, 2)
    })

    it('keeps B = K as a fixed point', () => {
      const size = 1
      const B = new Float32Array([1.0])
      const result = runSteps(B, size, 0.5, 1.0, 0, 0.1, 1.0, 100)

      expect(result[0]).toBeCloseTo(1.0, 6)
    })

    it('keeps B = 0 at 0', () => {
      const size = 1
      const B = new Float32Array([0])
      const result = runSteps(B, size, 0.5, 1.0, 0, 0.1, 1.0, 100)

      expect(result[0]).toBe(0)
    })
  })

  describe('diffusion-only (mu = 0)', () => {
    it('conserves mass across steps', () => {
      const size = 8
      const B = new Float32Array(size * size)
      B[(4 * size) + 4] = 1.0
      B[(2 * size) + 5] = 0.3
      const initialMass = B.reduce((sum, v) => sum + v, 0)

      const result = runSteps(B, size, 0, 1.0, 0.1, 0.1, 1.0, 50)

      const finalMass = Array.from(result).reduce((sum, v) => sum + v, 0)
      expect(finalMass).toBeCloseTo(initialMass, 4)
    })

    it('spreads a single-cell seed symmetrically to four neighbors after one step', () => {
      const size = 5
      const B = new Float32Array(size * size)
      const cx = 2
      const cy = 2
      B[(cy * size) + cx] = 1.0

      const result = runSteps(B, size, 0, 1.0, 0.1, 0.1, 1.0, 1)

      const north = result[((cy - 1) * size) + cx]
      const south = result[((cy + 1) * size) + cx]
      const east = result[(cy * size) + (cx + 1)]
      const west = result[(cy * size) + (cx - 1)]

      expect(north).toBeGreaterThan(0)
      expect(north).toBeCloseTo(south, 10)
      expect(north).toBeCloseTo(east, 10)
      expect(north).toBeCloseTo(west, 10)
    })
  })
})
