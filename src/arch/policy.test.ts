import { describe, expect, it } from 'vitest'
import { CHUNK_PERIOD_MS, createChunkPacer, MIN_DRAW_INTERVAL_MS, nextSerialAction } from './policy'

describe('chunk pacer', () => {
  it('schedules chunks one period apart when they run on time', () => {
    const pacer = createChunkPacer(10)
    pacer.reset(0)
    expect(pacer.waitMs(0)).toBe(0)
    pacer.begin(0)
    expect(pacer.waitMs(4)).toBe(6)
    pacer.begin(10)
    expect(pacer.waitMs(12)).toBe(8)
  })

  it('never builds more than one chunk of debt after a stall', () => {
    const pacer = createChunkPacer(10)
    pacer.reset(0)
    pacer.begin(0)
    // 100 ms stall: nine chunks were missed, only one runs immediately afterwards.
    pacer.begin(100)
    expect(pacer.waitMs(103)).toBe(0) // the single catch-up chunk
    pacer.begin(103)
    expect(pacer.waitMs(104)).toBe(6) // back on the 10 ms grid anchored at 100
  })

  it('runs back to back under sustained overload', () => {
    const pacer = createChunkPacer(10)
    pacer.reset(0)
    let t = 0
    for (let i = 0; i < 5; i += 1) {
      expect(pacer.waitMs(t)).toBe(0)
      pacer.begin(t)
      t += 25 // each chunk takes longer than its period
    }
  })

  it('targets 120 steps/s with 2-step chunks', () => {
    expect(CHUNK_PERIOD_MS).toBeCloseTo(1000 / 60)
  })
})

describe('serial (single-thread) action rule', () => {
  it('draws a waiting state before the next chunk once 1/60 s has passed', () => {
    expect(nextSerialAction(100, { undrawn: true, lastDrawStart: 80, chunkWaitMs: 0 })).toEqual({ kind: 'draw' })
  })

  it('waits for whichever comes first: the draw slot or the next chunk', () => {
    const lastDrawStart = 100
    const now = lastDrawStart + 10
    const drawWait = MIN_DRAW_INTERVAL_MS - 10
    const action = nextSerialAction(now, { undrawn: true, lastDrawStart, chunkWaitMs: 20 })
    expect(action.kind).toBe('wait')
    expect(action.kind === 'wait' && action.ms).toBeCloseTo(drawWait)
    expect(nextSerialAction(now, { undrawn: true, lastDrawStart, chunkWaitMs: 2 })).toEqual({ kind: 'wait', ms: 2 })
  })

  it('runs a due chunk when the draw is not allowed yet', () => {
    expect(nextSerialAction(105, { undrawn: true, lastDrawStart: 100, chunkWaitMs: 0 })).toEqual({ kind: 'chunk' })
  })

  it('without a waiting state, runs or waits for the next chunk', () => {
    expect(nextSerialAction(0, { undrawn: false, lastDrawStart: -Infinity, chunkWaitMs: 0 })).toEqual({ kind: 'chunk' })
    expect(nextSerialAction(0, { undrawn: false, lastDrawStart: -Infinity, chunkWaitMs: 7 })).toEqual({ kind: 'wait', ms: 7 })
  })

  it('pairs every chunk with one draw when a chunk takes longer than a frame', () => {
    // Simulate an overloaded thread: chunk 30 ms, draw 10 ms.
    let now = 0
    let undrawn = false
    let lastDrawStart = -Infinity
    const pacer = createChunkPacer()
    pacer.reset(0)
    const log: string[] = []
    while (log.length < 8) {
      const action = nextSerialAction(now, { undrawn, lastDrawStart, chunkWaitMs: pacer.waitMs(now) })
      if (action.kind === 'wait') now += action.ms
      else if (action.kind === 'chunk') { pacer.begin(now); now += 30; undrawn = true; log.push('c') }
      else { lastDrawStart = now; now += 10; undrawn = false; log.push('d') }
    }
    expect(log.join('')).toBe('cdcdcdcd')
  })
})
