import { describe, expect, it } from 'vitest'
import { stepEngine, summarizeGrid } from './engine'
import { createEmptyGrid } from './grid'
import { createDefaultParams } from './params'
import { createQuorumTracker } from './quorum-tracker'
import { createScenario } from './scenarios'

function runScenario(
  stepCount: number,
  build: Parameters<typeof createScenario>[1],
  configure?: (params: ReturnType<typeof createDefaultParams>) => void,
) {
  const grid = createEmptyGrid(128)
  const params = createDefaultParams()
  configure?.(params)

  createScenario(grid, build)

  const simTime = stepEngine(grid, params, stepCount, 0)
  const summary = summarizeGrid(grid, simTime)

  return { grid, params, summary }
}

function meanInMask(values: Float32Array, mask: Float32Array): number {
  let sum = 0
  let count = 0

  for (let index = 0; index < values.length; index += 1) {
    if (mask[index] <= 0) {
      continue
    }

    sum += values[index]
    count += 1
  }

  return count === 0 ? 0 : sum / count
}

function activeFractionInMask(values: Float32Array, mask: Float32Array): number {
  let active = 0
  let count = 0

  for (let index = 0; index < values.length; index += 1) {
    if (mask[index] <= 0) {
      continue
    }

    count += 1

    if (values[index] >= 0.5) {
      active += 1
    }
  }

  return count === 0 ? 0 : active / count
}

describe('phase 1 quorum behavior', () => {
  it('keeps a subcritical colony mostly OFF while a larger colony turns ON', () => {
    const small = runScenario(1400, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.05, density: 1 }],
    })
    const large = runScenario(1400, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.12, density: 1 }],
    })

    expect(meanInMask(small.grid.Q, small.grid.B)).toBeLessThan(0.05)
    expect(meanInMask(large.grid.Q, large.grid.B)).toBeGreaterThan(0.95)
  })

  it('lets close subcritical colonies communicate better than far ones', () => {
    const closePair = runScenario(1800, {
      colonies: [
        { cx: 0.43, cy: 0.5, r: 0.06, density: 1 },
        { cx: 0.57, cy: 0.5, r: 0.06, density: 1 },
      ],
    })
    const farPair = runScenario(1800, {
      colonies: [
        { cx: 0.35, cy: 0.5, r: 0.06, density: 1 },
        { cx: 0.65, cy: 0.5, r: 0.06, density: 1 },
      ],
    })

    expect(meanInMask(closePair.grid.Q, closePair.grid.B)).toBeGreaterThan(
      meanInMask(farPair.grid.Q, farPair.grid.B) + 0.5,
    )
    expect(activeFractionInMask(closePair.grid.Q, closePair.grid.B)).toBeGreaterThan(
      activeFractionInMask(farPair.grid.Q, farPair.grid.B),
    )
  })

  it('suppresses activation when a quenching disk overlaps the colony', () => {
    const plain = runScenario(1800, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.12, density: 1 }],
    })
    const quenched = runScenario(1800, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.12, density: 1 }],
      quenchingDisks: [{ cx: 0.5, cy: 0.5, r: 0.06, intensity: 0.2 }],
    })

    expect(activeFractionInMask(plain.grid.Q, plain.grid.B)).toBeGreaterThan(0.9)
    expect(activeFractionInMask(quenched.grid.Q, quenched.grid.B)).toBeLessThan(0.1)
  })

  it('lets max quenching suppress the overlapped colony region', () => {
    const quenched = runScenario(4000, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.16, density: 1 }],
      quenchingDisks: [{ cx: 0.5, cy: 0.5, r: 0.08, intensity: 0.5 }],
    })

    expect(activeFractionInMask(quenched.grid.Q, quenched.grid.E)).toBeLessThan(0.1)
    expect(activeFractionInMask(quenched.grid.Q, quenched.grid.B)).toBeGreaterThan(0.1)
  }, 15_000)
})

describe('phase 3 time-to-quorum readout', () => {
  it('records the first simTime at which biomass ON fraction crosses quorum', () => {
    const grid = createEmptyGrid(128)
    const params = createDefaultParams()
    const tracker = createQuorumTracker(params.quorumFraction)

    createScenario(grid, {
      colonies: [{ cx: 0.5, cy: 0.5, r: 0.12, density: 1 }],
    })

    let simTime = 0
    const stepsPerSample = 50
    const maxSamples = 400
    let samples = 0

    while (tracker.snapshot().timeToQuorum === null && samples < maxSamples) {
      simTime = stepEngine(grid, params, stepsPerSample, simTime)
      const summary = summarizeGrid(grid, simTime)
      tracker.observe(summary.simTime, summary.biomassActiveFraction)
      samples += 1
    }

    const snapshot = tracker.snapshot()

    expect(snapshot.timeToQuorum).not.toBeNull()
    expect(snapshot.timeToQuorum!).toBeGreaterThan(0)
    expect(snapshot.onFraction).toBeGreaterThanOrEqual(params.quorumFraction)
  })
})
