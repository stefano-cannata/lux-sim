import { describe, expect, it } from 'vitest'
import { createRuntimeMetrics } from './runtime-metrics'

describe('createRuntimeMetrics', () => {
  it('uses the injected clock for default timestamps', () => {
    let clock = 0
    const metrics = createRuntimeMetrics(() => clock)
    for (const t of [0, 250, 500, 750, 1000]) {
      clock = t
      metrics.recordRender()
    }
    expect(metrics.snapshot({ targetSps: 30 })).toEqual({ fps: 4, targetSps: 30, actualSps: 0 })
  })

  it('measures actual SPS from step samples', () => {
    const metrics = createRuntimeMetrics(() => 1000)
    for (const timestamp of [0, 250, 500, 750, 1000]) {
      metrics.recordRender(timestamp)
      metrics.recordSteps(2, timestamp)
    }
    expect(metrics.snapshot({ targetSps: 8 })).toEqual({ fps: 4, targetSps: 8, actualSps: 8 })
  })

  it('prunes stale samples across successive snapshots', () => {
    let clock = 1200
    const metrics = createRuntimeMetrics(() => clock)
    for (const t of [0, 400, 800, 1200]) metrics.recordRender(t)
    metrics.recordSteps(2, 0)
    metrics.recordSteps(4, 400)
    metrics.recordSteps(8, 1200)
    expect(metrics.snapshot({ targetSps: 6 })).toEqual({ fps: 3, targetSps: 6, actualSps: 10 })
    clock = 2200
    expect(metrics.snapshot({ targetSps: 6 })).toEqual({ fps: 0, targetSps: 6, actualSps: 0 })
  })

  it('handles out-of-order sample timestamps', () => {
    const metrics = createRuntimeMetrics(() => 1000)
    for (const t of [1000, 250, 750, 500]) metrics.recordRender(t)
    metrics.recordSteps(3, 1000)
    metrics.recordSteps(2, 0)
    metrics.recordSteps(4, 500)
    expect(metrics.snapshot({ targetSps: 30 })).toEqual({ fps: 4, targetSps: 30, actualSps: 7 })
  })

  it('reports the configured target after reset', () => {
    const metrics = createRuntimeMetrics(() => 1000)
    metrics.recordRender(0)
    metrics.recordSteps(6, 500)
    metrics.reset()
    expect(metrics.snapshot({ targetSps: 30 })).toEqual({ fps: 0, targetSps: 30, actualSps: 0 })
  })
})
