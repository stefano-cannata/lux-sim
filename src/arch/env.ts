import type { EngineSummary } from '../simulation/engine'

/**
 * Scheduling primitives a loop needs, injectable so tests can run without a browser.
 * `now()` is wall-clock epoch time in ms (`performance.timeOrigin + performance.now()`),
 * so records taken on the main thread and inside a Worker share one time axis.
 */
export type LoopEnv = {
  now: () => number
  /** Queue `fn` as a new task (unclamped, unlike nested `setTimeout(fn, 0)`). */
  post: (fn: () => void) => void
  /** Run `fn` as a new task after roughly `ms` milliseconds. */
  after: (ms: number, fn: () => void) => void
  /** Run `fn` before the next frame (main thread only). */
  frame?: (fn: () => void) => void
}

export function browserEnv(): LoopEnv {
  const channel = new MessageChannel()
  const queue: (() => void)[] = []
  channel.port1.onmessage = () => { queue.shift()?.() }
  const post = (fn: () => void) => {
    queue.push(fn)
    channel.port2.postMessage(null)
  }
  const origin = performance.timeOrigin
  return {
    now: () => origin + performance.now(),
    post,
    // The timer callback only queues the real work as a MessageChannel task. Timers are
    // therefore always created from non-timer tasks (nesting level 0), which avoids the
    // HTML ≥ 4 ms clamp for nested timers.
    after: (ms, fn) => { setTimeout(() => post(fn), ms) },
    frame: typeof requestAnimationFrame === 'function' ? fn => { requestAnimationFrame(() => fn()) } : undefined,
  }
}

/** One completed scheduling chunk: b steps plus the summary (and, in W-Transfer, the pooled copy). */
export type ChunkRecord = { chunk: number; tStart: number; tEnd: number }
/** One completed draw, timed on the thread that drew it (`tEnd` is right after putImageData). */
export type DrawRecord = { chunk: number; drawnSeq: number; tStart: number; tEnd: number; summary: EngineSummary }
export type RunRecords = { chunks: ChunkRecord[]; draws: DrawRecord[] }
