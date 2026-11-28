import { describe, expect, it } from 'vitest'
import { createEmptyGrid } from './grid'
import { createDefaultParams } from './params'
import { applyPreset, PRESET_OPTIONS } from './presets'
import { fastPow, KERNELS, stepK1 } from './kernels'
import type { GridState, ModelParams } from '../types/state'

function presetGrid(size: number, preset: (typeof PRESET_OPTIONS)[number]['id']): GridState {
  const grid = createEmptyGrid(size)
  applyPreset(grid, preset)
  return grid
}

function bitsEqual(a: Float32Array, b: Float32Array): number {
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length)
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length)
  for (let i = 0; i < x.length; i += 1) if (x[i] !== y[i]) return i
  return -1
}

function maxAbsDiff(a: Float32Array, b: Float32Array): number {
  let max = 0
  for (let i = 0; i < a.length; i += 1) max = Math.max(max, Math.abs(a[i] - b[i]))
  return max
}

describe('fastPow', () => {
  it('matches ** to within a few ulp for integer exponents 1..8', () => {
    for (let n = 1; n <= 8; n += 1) {
      for (const a of [0, 1e-30, 1e-6, 0.034, 0.34, 0.5, 1, 1.7, 5]) {
        const exact = a ** n
        expect(Math.abs(fastPow(a, n) - exact)).toBeLessThanOrEqual(Math.abs(exact) * 4 * Number.EPSILON)
      }
    }
  })

  it('falls back to ** for non-integer exponents', () => {
    expect(fastPow(0.5, 2.5)).toBe(0.5 ** 2.5)
  })
})

describe('kernel ladder equivalence', () => {
  const sizes = [1, 2, 3, 5, 32]

  it('K1 is bit-identical to K0_noPow on every preset, with and without growth', () => {
    for (const size of sizes) {
      for (const preset of PRESET_OPTIONS) {
        for (const growthEnabled of [false, true]) {
          const params: ModelParams = { ...createDefaultParams(), growthEnabled }
          const ref = presetGrid(size, preset.id)
          const tuned = presetGrid(size, preset.id)
          const t0 = KERNELS.K0_noPow(ref, params, 25, 0)
          const t1 = stepK1(tuned, params, 25, 0)
          expect(t1).toBe(t0)
          for (const field of ['A', 'Q', 'B', 'E'] as const) {
            expect(bitsEqual(tuned[field], ref[field]), `${field} size=${size} ${preset.id} growth=${growthEnabled}`).toBe(-1)
          }
        }
      }
    }
  })

  it('K1 matches K0_noPow for non-default Hill exponents (generic path)', () => {
    for (const n of [1, 2, 3, 5, 8, 2.5]) {
      const params: ModelParams = { ...createDefaultParams(), n }
      const ref = presetGrid(32, 'S3')
      const tuned = presetGrid(32, 'S3')
      KERNELS.K0_noPow(ref, params, 20)
      stepK1(tuned, params, 20)
      expect(bitsEqual(tuned.A, ref.A), `A n=${n}`).toBe(-1)
      expect(bitsEqual(tuned.Q, ref.Q), `Q n=${n}`).toBe(-1)
    }
  })

  it('K0_noPow stays within a small tolerance of K0 over many steps', () => {
    const params = createDefaultParams()
    const ref = presetGrid(64, 'S1')
    const noPow = presetGrid(64, 'S1')
    KERNELS.K0(ref, params, 400)
    KERNELS.K0_noPow(noPow, params, 400)
    expect(maxAbsDiff(noPow.A, ref.A)).toBeLessThan(1e-5)
    expect(maxAbsDiff(noPow.Q, ref.Q)).toBeLessThan(1e-5)
  })

  it('K1 swaps buffers instead of copying, keeping four distinct arrays', () => {
    const grid = presetGrid(16, 'S1')
    const { A, scratchA } = grid
    stepK1(grid, createDefaultParams(), 1)
    expect(grid.A).toBe(scratchA)
    expect(grid.scratchA).toBe(A)
    stepK1(grid, createDefaultParams(), 1)
    expect(grid.A).toBe(A)
    expect(new Set([grid.A, grid.Q, grid.scratchA, grid.scratchQ]).size).toBe(4)
  })
})
