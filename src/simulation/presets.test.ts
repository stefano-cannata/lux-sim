import { describe, expect, it } from 'vitest'
import { createEmptyGrid } from './grid'
import { createDefaultParams, GRID_SIZES } from './params'
import { applyPreset, PRESET_OPTIONS } from './presets'

function collectOccupiedBounds(layer: Float32Array, size: number) {
  let minX = size
  let maxX = -1
  let minY = size
  let maxY = -1

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (layer[(y * size) + x] <= 0) {
        continue
      }

      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }
  }

  if (maxX === -1 || maxY === -1) {
    throw new Error('Expected occupied cells in layer')
  }

  return { minX, maxX, minY, maxY }
}

describe('presets', () => {
  it('includes the Phase 1 communication presets', () => {
    expect(PRESET_OPTIONS.map(({ id }) => id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6'])
  })

  it.each(PRESET_OPTIONS.map(({ id }) => id))('applies %s without leaving stale A or Q state', (presetId) => {
    const grid = createEmptyGrid(128)

    grid.A.fill(1)
    grid.Q.fill(1)

    applyPreset(grid, presetId)

    expect(Math.max(...Array.from(grid.A))).toBe(0)
    expect(Math.max(...Array.from(grid.Q))).toBe(0)
  })

  it('creates deterministic S1 geometry', () => {
    const gridA = createEmptyGrid(128)
    const gridB = createEmptyGrid(128)

    applyPreset(gridA, 'S1')
    applyPreset(gridB, 'S1')

    expect(Array.from(gridA.B)).toEqual(Array.from(gridB.B))
    expect(Array.from(gridA.E)).toEqual(Array.from(gridB.E))
  })

  it('creates an S2 quenching disk centered on the colony', () => {
    const grid = createEmptyGrid(128)

    applyPreset(grid, 'S2')

    const centerIndex = (64 * 128) + 64
    const cornerIndex = 0

    expect(grid.E[centerIndex]).toBeGreaterThan(0)
    expect(grid.E[cornerIndex]).toBe(0)
    expect(grid.B[centerIndex]).toBeGreaterThan(0)
  })

  it('creates a tiny S6 seed centered on the grid', () => {
    const grid = createEmptyGrid(128)

    applyPreset(grid, 'S6')

    const centerIndex = (64 * 128) + 64
    const cornerIndex = 0

    expect(grid.B[centerIndex]).toBeGreaterThan(0)
    expect(grid.B[cornerIndex]).toBe(0)
    expect(grid.E[centerIndex]).toBe(0)
  })

  it('creates an S3 barrier with the expected vertical span and width', () => {
    const grid = createEmptyGrid(128)

    applyPreset(grid, 'S3')

    const barrierRow = 64
    const insideBarrierLeft = (barrierRow * 128) + 60
    const insideBarrierRight = (barrierRow * 128) + 67
    const outsideBarrierLeft = (barrierRow * 128) + 59
    const outsideBarrierRight = (barrierRow * 128) + 68
    const topBarrier = (23 * 128) + 63
    const bottomBarrier = (104 * 128) + 63
    const leftColonyCenter = (64 * 128) + 36
    const rightColonyCenter = (64 * 128) + 92

    expect(grid.E[insideBarrierLeft]).toBeGreaterThan(0)
    expect(grid.E[insideBarrierRight]).toBeGreaterThan(0)
    expect(grid.E[outsideBarrierLeft]).toBe(0)
    expect(grid.E[outsideBarrierRight]).toBe(0)
    expect(grid.E[topBarrier]).toBeGreaterThan(0)
    expect(grid.E[bottomBarrier]).toBeGreaterThan(0)
    expect(grid.B[leftColonyCenter]).toBeGreaterThan(0)
    expect(grid.B[rightColonyCenter]).toBeGreaterThan(0)
  })

  it.each([
    {
      presetId: 'S4' as const,
      expectedBounds: [
        { minX: 47, maxX: 62, minY: 56, maxY: 71 },
        { minX: 65, maxX: 80, minY: 56, maxY: 71 },
      ],
      expectedGapWidth: 2,
    },
    {
      presetId: 'S5' as const,
      expectedBounds: [
        { minX: 37, maxX: 51, minY: 56, maxY: 71 },
        { minX: 76, maxX: 90, minY: 56, maxY: 71 },
      ],
      expectedGapWidth: 24,
    },
  ])(
    'creates $presetId with the intended two-colony geometry',
    ({ presetId, expectedBounds, expectedGapWidth }) => {
      const grid = createEmptyGrid(128)

      applyPreset(grid, presetId)

      const leftHalf = new Float32Array(grid.B.length)
      const rightHalf = new Float32Array(grid.B.length)

      for (let y = 0; y < grid.size; y += 1) {
        for (let x = 0; x < grid.size; x += 1) {
          const index = (y * grid.size) + x
          if (x < grid.size / 2) {
            leftHalf[index] = grid.B[index]
          } else {
            rightHalf[index] = grid.B[index]
          }
        }
      }

      const leftBounds = collectOccupiedBounds(leftHalf, grid.size)
      const rightBounds = collectOccupiedBounds(rightHalf, grid.size)
      const gapWidth = rightBounds.minX - leftBounds.maxX - 1

      expect([leftBounds, rightBounds]).toEqual(expectedBounds)
      expect(gapWidth).toBe(expectedGapWidth)
    },
  )

  it('returns the Phase 1 default parameter regime', () => {
    expect(createDefaultParams()).toEqual({
      D: 0.9,
      delta: 0.015,
      theta: 0.34,
      alpha0: 0.0045,
      alpha1: 0.11,
      tau: 8.0,
      n: 4,
      BPaint: 1.0,
      EPaint: 0.2,
      dt: 0.1,
      dx: 1.0,
      quorumFraction: 0.02,
      growthEnabled: false,
      mu: 0.05,
      K: 1.0,
      DB: 0.01,
    })
  })

  it('exports supported grid sizes and preset ids', () => {
    expect(GRID_SIZES).toEqual([64, 128, 256, 512, 1024])
    expect(PRESET_OPTIONS.map(({ id }) => id)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6'])
  })
})
