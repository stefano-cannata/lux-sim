import { describe, expect, it } from 'vitest'
import { stepEngine, summarizeGrid } from './engine'
import { createEmptyGrid } from './grid'
import { createDefaultParams } from './params'
import type { GridState } from '../types/state'

function cloneGrid(grid: GridState): GridState {
  const copy = createEmptyGrid(grid.size)
  for (const field of ['A', 'Q', 'B', 'E', 'scratchA', 'scratchQ', 'scratchB'] as const) {
    copy[field].set(grid[field])
  }
  return copy
}

describe('engine', () => {
  it('uses Q directly for feedback', () => {
    const grid = createEmptyGrid(1)
    const params = createDefaultParams()
    params.D = 0
    params.delta = 0
    params.alpha0 = 0
    params.alpha1 = 1
    params.dt = 1
    params.theta = 100
    params.tau = 1
    grid.B[0] = 1
    grid.Q[0] = 0.6

    stepEngine(grid, params, 1)

    expect(grid.A[0]).toBeCloseTo(0.6)
  })

  it('keeps A non-negative after a step', () => {
    const grid = createEmptyGrid(8)
    grid.A.fill(0.1)
    const params = createDefaultParams()

    stepEngine(grid, params, 1)

    expect(Math.min(...Array.from(grid.A))).toBeGreaterThanOrEqual(0)
  })

  it('reports active fraction only across biomass-containing cells', () => {
    const grid = createEmptyGrid(4)

    grid.B[0] = 1
    grid.B[1] = 1
    grid.Q[0] = 0.6
    grid.Q[1] = 0.4
    grid.Q[2] = 1
    grid.Q[3] = 1

    const summary = summarizeGrid(grid, 0)

    expect(summary.biomassActiveFraction).toBe(0.5)
  })

  it('reports zero active fraction when no biomass is present', () => {
    const grid = createEmptyGrid(4)
    grid.Q.fill(1)

    const summary = summarizeGrid(grid, 0)

    expect(summary.biomassActiveFraction).toBe(0)
  })

  it('leaves B byte-identical when growthEnabled is false', () => {
    const size = 8
    const grid = createEmptyGrid(size)
    const params = createDefaultParams()
    params.growthEnabled = false

    for (let i = 0; i < grid.B.length; i += 1) {
      grid.B[i] = ((i * 0.137) % 1) * 0.8
    }
    const before = new Float32Array(grid.B)

    stepEngine(grid, params, 100)

    expect(Array.from(grid.B)).toEqual(Array.from(before))
  })

  it('grows a seeded B cell when growthEnabled is true', () => {
    const size = 64
    const grid = createEmptyGrid(size)
    const params = createDefaultParams()
    params.growthEnabled = true
    params.mu = 0.1
    params.K = 1.0
    params.DB = 0.02

    const cx = size / 2
    const cy = size / 2
    const centerIndex = (cy * size) + cx
    grid.B[centerIndex] = 0.5

    stepEngine(grid, params, 200)

    let occupied = 0
    for (let i = 0; i < grid.B.length; i += 1) {
      if (grid.B[i] > 1e-6) {
        occupied += 1
      }
    }

    expect(occupied).toBeGreaterThan(1)
    expect(grid.B[centerIndex]).toBeGreaterThan(0)
  })

  it('observes biomass edits at the supplied time without changing any array', () => {
    const grid = createEmptyGrid(2)
    grid.A.set([1, 2, 3, 4])
    grid.Q.set([0.5, 0.4, 1, 1])
    grid.B.set([1, 1, 0, 1e-7])
    expect(summarizeGrid(grid, 2)).toEqual({ simTime: 2, meanA: 2.5, biomassActiveFraction: 0.5 })
    grid.B[1] = 0
    const before = cloneGrid(grid)
    expect(summarizeGrid(grid, 2)).toEqual({ simTime: 2, meanA: 2.5, biomassActiveFraction: 1 })
    expect(grid).toEqual(before)
  })

  it('updates Q from the newly computed A and keeps the sequential scheme', () => {
    const grid = createEmptyGrid(1)
    const params = { ...createDefaultParams(), D: 0, dt: 0.2, n: 2 }
    grid.A[0] = 1
    grid.B[0] = 1
    grid.Q[0] = 0.25
    grid.E[0] = 0.5
    const nextA = 1 + params.dt * (params.alpha0 + params.alpha1 * 0.25 - (params.delta + 4 * 0.5))
    const hill = nextA ** 2 / (nextA ** 2 + params.theta ** 2)
    const nextQ = 0.25 + params.dt * (hill - 0.25) / params.tau
    expect(stepEngine(grid, params, 1, 3)).toBe(3.2)
    expect(grid.A[0]).toBeCloseTo(nextA, 6)
    expect(grid.Q[0]).toBeCloseTo(nextQ, 6)
  })

  it.each([false, true])('preserves equal-work states across batch/observation boundaries (growth=%s)', (growthEnabled) => {
    const oneBatch = createEmptyGrid(8)
    const params = { ...createDefaultParams(), growthEnabled }
    for (let i = 0; i < oneBatch.A.length; i += 1) {
      oneBatch.A[i] = (i % 7) / 10
      oneBatch.Q[i] = (i % 3) / 4
      oneBatch.B[i] = (i % 5) / 5
      oneBatch.E[i] = (i % 2) / 10
    }
    const splitBatches = cloneGrid(oneBatch)
    const time = stepEngine(oneBatch, params, 20)
    let splitTime = 0
    for (const count of [3, 8, 1, 8]) {
      splitTime = stepEngine(splitBatches, params, count, splitTime)
      summarizeGrid(splitBatches, splitTime)
    }
    expect(splitTime).toBe(time)
    expect(splitBatches).toEqual(oneBatch)
    expect(summarizeGrid(splitBatches, splitTime)).toEqual(summarizeGrid(oneBatch, time))
  })
})
