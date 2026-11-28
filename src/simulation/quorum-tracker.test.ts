import { describe, expect, it } from 'vitest'
import { createQuorumTracker } from './quorum-tracker'

describe('createQuorumTracker', () => {
  it('reports no first-passage time before the threshold is crossed', () => {
    const tracker = createQuorumTracker(0.1)

    tracker.observe(1.0, 0.02)
    tracker.observe(2.0, 0.05)

    expect(tracker.snapshot()).toEqual({
      onFraction: 0.05,
      timeToQuorum: null,
    })
  })

  it('records the first simulation time at which the threshold is crossed', () => {
    const tracker = createQuorumTracker(0.1)

    tracker.observe(1.0, 0.02)
    tracker.observe(2.0, 0.15)
    tracker.observe(3.0, 0.4)

    expect(tracker.snapshot()).toEqual({
      onFraction: 0.4,
      timeToQuorum: 2.0,
    })
  })

  it('keeps the original first-passage time after brief dips below the threshold', () => {
    const tracker = createQuorumTracker(0.1)

    tracker.observe(1.0, 0.2)
    tracker.observe(2.0, 0.05)
    tracker.observe(3.0, 0.25)

    expect(tracker.snapshot().timeToQuorum).toBe(1.0)
  })

  it('resets both readings', () => {
    const tracker = createQuorumTracker(0.1)

    tracker.observe(1.0, 0.3)
    tracker.reset()

    expect(tracker.snapshot()).toEqual({
      onFraction: 0,
      timeToQuorum: null,
    })
  })

  it('discards a crossing recorded under a different threshold', () => {
    const tracker = createQuorumTracker(0.1)

    tracker.observe(1.0, 0.15)
    tracker.setThreshold(0.2)

    expect(tracker.snapshot()).toEqual({ onFraction: 0.15, timeToQuorum: null })

    tracker.observe(2.0, 0.25)

    expect(tracker.snapshot().timeToQuorum).toBe(2.0)
  })

  it('treats a fresh threshold change as re-arming when there was no prior passage', () => {
    const tracker = createQuorumTracker(0.2)

    tracker.observe(1.0, 0.15)
    tracker.setThreshold(0.1)

    expect(tracker.snapshot().timeToQuorum).toBe(null)

    tracker.observe(2.0, 0.15)

    expect(tracker.snapshot().timeToQuorum).toBe(2.0)
  })

  it('preserves the first crossing when the threshold has not changed', () => {
    const tracker = createQuorumTracker(0.1)
    tracker.observe(1, 0.2)
    tracker.setThreshold(0.1)
    tracker.observe(2, 0.2)
    expect(tracker.snapshot().timeToQuorum).toBe(1)
  })
})
