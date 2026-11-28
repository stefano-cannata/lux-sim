import { describe, expect, it } from 'vitest'
import { createEmptyGrid } from './grid'
import { createScenario } from './scenarios'

describe('createScenario', () => {
  it('fills biomass disks and quenching rectangles from normalized geometry', () => {
    const grid = createEmptyGrid(10)

    createScenario(grid, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.2, density: 1 }],
      quenchingRects: [{ x0: 0.4, x1: 0.6, y0: 0.0, y1: 1.0, intensity: 0.25 }],
    })

    const centerIndex = (5 * 10) + 5
    const barrierIndex = (2 * 10) + 4

    expect(grid.B[centerIndex]).toBe(1)
    expect(grid.E[barrierIndex]).toBe(0.25)
    expect(Math.max(...Array.from(grid.A))).toBe(0)
    expect(Math.max(...Array.from(grid.Q))).toBe(0)
  })

  it('fills quenching disks from normalized geometry', () => {
    const grid = createEmptyGrid(10)

    createScenario(grid, {
      quenchingDisks: [{ cx: 0.5, cy: 0.5, r: 0.2, intensity: 0.3 }],
    })

    const centerIndex = (5 * 10) + 5
    const cornerIndex = 0

    expect(grid.E[centerIndex]).toBeCloseTo(0.3)
    expect(grid.E[cornerIndex]).toBe(0)
    expect(Math.max(...Array.from(grid.B))).toBe(0)
  })

  it('clears existing state before applying a new scenario', () => {
    const grid = createEmptyGrid(8)
    grid.A.fill(2)
    grid.Q.fill(1)
    grid.B.fill(1)
    grid.E.fill(0.5)

    createScenario(grid, {
      colonies: [{ cx: 0.25, cy: 0.25, r: 0.15, density: 0.6 }],
    })

    expect(Math.max(...Array.from(grid.A))).toBe(0)
    expect(Math.max(...Array.from(grid.Q))).toBe(0)
    expect(Math.max(...Array.from(grid.E))).toBe(0)
    expect(Math.max(...Array.from(grid.B))).toBeCloseTo(0.6)
  })

  it('rejects malformed normalized geometry before mutating the grid', () => {
    const grid = createEmptyGrid(8)
    grid.B.fill(1)

    expect(() => {
      createScenario(grid, {
        colonies: [{ cx: 1.2, cy: 0.25, r: 0.15, density: 0.6 }],
      })
    }).toThrow(RangeError)

    expect(Math.max(...Array.from(grid.B))).toBe(1)
  })
})
