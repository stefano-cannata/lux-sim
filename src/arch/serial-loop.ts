import type { SimCore } from './core'
import type { ChunkRecord, DrawRecord, LoopEnv } from './env'
import { createChunkPacer, nextSerialAction } from './policy'

/**
 * Simulation and drawing on one thread: Main-Direct (main thread) and W-Offscreen
 * (inside its Worker). The chunk and the draw are separate tasks, so the event loop
 * can dispatch pending input between them; the longest uninterrupted task is
 * therefore one chunk (2c + s) or one draw (r), not both back to back.
 */
export type SerialLoop = {
  start: () => void
  stop: () => void
  /** Run exactly `n` chunks unpaced, each followed by a draw; resolves after the last draw. */
  runChunks: (n: number) => Promise<void>
  /** Forget records and draw state (call `core.reset()` separately). */
  clear: () => void
  readonly chunks: ChunkRecord[]
  readonly draws: DrawRecord[]
}

export function createSerialLoop(options: {
  core: SimCore
  env: LoopEnv
  draw: () => void
  onDraw?: (record: DrawRecord) => void
}): SerialLoop {
  const { core, env } = options
  const pacer = createChunkPacer()
  let generation = 0
  let running = false
  let paced = true
  let remaining = 0
  let undrawn = false
  let lastDrawStart = -Infinity
  let finishRun: (() => void) | null = null
  let chunks: ChunkRecord[] = []
  let draws: DrawRecord[] = []

  function schedule(g: number, ms: number): void {
    const run = () => tick(g)
    if (ms <= 0) env.post(run)
    else env.after(ms, run)
  }

  function drawNow(now: number): void {
    options.draw()
    const record = { chunk: core.chunk, drawnSeq: core.appliedSeq, tStart: now, tEnd: env.now(), summary: core.summary }
    lastDrawStart = now
    undrawn = false
    draws.push(record)
    options.onDraw?.(record)
  }

  function chunkNow(now: number): void {
    if (paced) pacer.begin(now)
    core.runChunk()
    chunks.push({ chunk: core.chunk, tStart: now, tEnd: env.now() })
    undrawn = true
  }

  function tick(g: number): void {
    if (g !== generation || !running) return
    const now = env.now()
    if (!paced) {
      if (undrawn) drawNow(now)
      else if (remaining > 0) { remaining -= 1; chunkNow(now) }
      else {
        running = false
        finishRun?.()
        finishRun = null
        return
      }
      schedule(g, 0)
      return
    }
    const action = nextSerialAction(now, { undrawn, lastDrawStart, chunkWaitMs: pacer.waitMs(now) })
    if (action.kind === 'wait') {
      schedule(g, action.ms)
      return
    }
    if (action.kind === 'draw') drawNow(now)
    else chunkNow(now)
    schedule(g, 0)
  }

  return {
    get chunks() { return chunks },
    get draws() { return draws },
    start() {
      generation += 1
      running = true
      paced = true
      pacer.reset(env.now())
      schedule(generation, 0)
    },
    stop() {
      generation += 1
      running = false
      finishRun = null
    },
    runChunks(n) {
      generation += 1
      running = true
      paced = false
      remaining = n
      const done = new Promise<void>(resolve => { finishRun = resolve })
      schedule(generation, 0)
      return done
    },
    clear() {
      chunks = []
      draws = []
      undrawn = false
      lastDrawStart = -Infinity
    },
  }
}
