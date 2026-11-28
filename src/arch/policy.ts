/**
 * Common pacing and overload policy shared by all three architectures (blueprint v4 §5).
 *
 * - A scheduling chunk is b = 2 numerical steps; a summary + snapshot is published
 *   after every chunk (k = 1). Chunks never start faster than the 120 steps/s schedule.
 * - Bounded debt: a late chunk moves the schedule forward instead of queueing
 *   catch-up work, so at most one extra chunk follows a stall.
 * - Display fairness (single-thread variants): when a new state is waiting and at
 *   least 1/60 s has passed since the previous draw started, the draw runs before
 *   the next chunk.
 */
export const STEPS_PER_CHUNK = 2
export const TARGET_SPS = 120
export const CHUNK_PERIOD_MS = (1000 * STEPS_PER_CHUNK) / TARGET_SPS
export const MIN_DRAW_INTERVAL_MS = 1000 / 60

export type ChunkPacer = {
  reset: (now: number) => void
  /** Milliseconds until the next chunk may start (0 if it is due). */
  waitMs: (now: number) => number
  /** Record that a chunk starts at `now`. */
  begin: (now: number) => void
}

export function createChunkPacer(periodMs = CHUNK_PERIOD_MS): ChunkPacer {
  let nextDue = 0
  return {
    reset(now) { nextDue = now },
    waitMs(now) { return Math.max(0, nextDue - now) },
    begin(now) {
      // On schedule: the next chunk is due one period later. Late: the schedule is
      // re-anchored at `now`, which forgives the missed time (no catch-up burst).
      nextDue = Math.max(nextDue + periodMs, now)
    },
  }
}

export type SerialState = {
  /** A completed chunk has not been drawn yet. */
  undrawn: boolean
  lastDrawStart: number
  chunkWaitMs: number
}
export type SerialAction = { kind: 'draw' } | { kind: 'chunk' } | { kind: 'wait'; ms: number }

/** Next action of a thread that runs both the simulation and the draw. */
export function nextSerialAction(now: number, state: SerialState): SerialAction {
  if (state.undrawn) {
    const drawWait = state.lastDrawStart + MIN_DRAW_INTERVAL_MS - now
    if (drawWait <= 0) return { kind: 'draw' }
    if (state.chunkWaitMs > 0) return { kind: 'wait', ms: Math.min(drawWait, state.chunkWaitMs) }
    return { kind: 'chunk' }
  }
  if (state.chunkWaitMs <= 0) return { kind: 'chunk' }
  return { kind: 'wait', ms: state.chunkWaitMs }
}
