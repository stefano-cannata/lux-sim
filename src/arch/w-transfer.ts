import { frameOf, type ArchConfig } from './core'
import type { DrawRecord, LoopEnv, RunRecords } from './env'
import type { Architecture, DrawFrame, FromTransferWorker, Port, ToTransferWorker, TransferFrame } from './types'

/**
 * W-Transfer, main side: draws the newest received snapshot on requestAnimationFrame
 * (at most one draw per frame) and returns every slot to the Worker as soon as it is
 * drawn or superseded by a newer one.
 */
export function createWTransfer(config: ArchConfig, drawFrame: DrawFrame, port: Port, env: LoopEnv): Architecture {
  if (!env.frame) throw new Error('W-Transfer needs requestAnimationFrame')
  const requestFrame = env.frame
  const send = (message: ToTransferWorker, transfer?: Transferable[]) => port.post(message, transfer)
  let pending: TransferFrame | null = null
  let frameScheduled = false
  let accepting = false
  let lastChunk = 0
  let draws: DrawRecord[] = []
  let runTarget: { chunk: number; resolve: () => void } | null = null
  let onStopped: ((records: RunRecords) => void) | null = null
  let onReset: (() => void) | null = null
  let failure: Error | null = null
  let resolveReady!: () => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })

  function release(frame: TransferFrame): void {
    send({ kind: 'release', slot: frame.slot, size: frame.size, A: frame.A, Q: frame.Q, B: frame.B, E: frame.E },
      [frame.A.buffer, frame.Q.buffer, frame.B.buffer, frame.E.buffer] as ArrayBuffer[])
  }

  function onFrame(): void {
    frameScheduled = false
    const frame = pending
    if (!frame) return
    pending = null
    const tStart = env.now()
    drawFrame(frameOf(frame))
    const record: DrawRecord = { chunk: frame.chunk, drawnSeq: frame.appliedSeq, tStart, tEnd: env.now(), summary: frame.summary }
    draws.push(record)
    arch.onDraw?.(record)
    release(frame)
    if (runTarget && frame.chunk >= runTarget.chunk) {
      const { resolve } = runTarget
      runTarget = null
      resolve()
    }
  }

  port.listen(raw => {
    const message = raw as FromTransferWorker
    switch (message.kind) {
      case 'ready':
        resolveReady()
        return
      case 'frame':
        lastChunk = message.chunk
        if (!accepting) {
          release(message)
          return
        }
        if (pending) release(pending)
        pending = message
        if (!frameScheduled) {
          frameScheduled = true
          requestFrame(onFrame)
        }
        return
      case 'stopped':
        onStopped?.({ chunks: message.chunks, draws })
        onStopped = null
        return
      case 'reset-done':
        onReset?.()
        onReset = null
        return
      case 'error':
        failure = new Error(message.error)
        rejectReady(failure)
        console.error('W-Transfer worker failed:', message.error)
        return
    }
  })

  const arch: Architecture = {
    kind: 'w-transfer',
    ready,
    onDraw: null,
    start() {
      accepting = true
      send({ kind: 'start' })
    },
    stop() {
      accepting = false
      if (pending) {
        release(pending)
        pending = null
      }
      const stopped = new Promise<RunRecords>(resolve => { onStopped = resolve })
      send({ kind: 'stop' })
      return stopped
    },
    runChunks(n) {
      if (failure) return Promise.reject(failure)
      accepting = true
      const done = new Promise<void>(resolve => { runTarget = { chunk: lastChunk + n, resolve } })
      send({ kind: 'run', chunks: n })
      return done
    },
    reset() {
      draws = []
      lastChunk = 0
      const done = new Promise<void>(resolve => { onReset = resolve })
      send({ kind: 'reset' })
      return done
    },
    paint: edit => send({ kind: 'edit', edit }),
    dispose: () => port.close(),
  }
  send({ kind: 'init', config })
  return arch
}
