import type { ArchConfig } from './core'
import type { RunRecords } from './env'
import type { Architecture, FromOffscreenWorker, Port, ToOffscreenWorker } from './types'

/**
 * W-Offscreen, main side: forwards edits and lifecycle commands. The main thread runs
 * neither the simulation nor the draw; it only receives telemetry.
 */
export function createWOffscreen(config: ArchConfig, canvas: unknown, port: Port, transfer: Transferable[] = []): Architecture {
  const send = (message: ToOffscreenWorker, list?: Transferable[]) => port.post(message, list)
  let onStopped: ((records: RunRecords) => void) | null = null
  let onRan: (() => void) | null = null
  let onReset: (() => void) | null = null
  let failure: Error | null = null
  let resolveReady!: () => void
  let rejectReady!: (error: Error) => void
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })

  port.listen(raw => {
    const message = raw as FromOffscreenWorker
    switch (message.kind) {
      case 'ready':
        resolveReady()
        return
      case 'drawn':
        arch.onDraw?.(message.record)
        return
      case 'ran':
        onRan?.()
        onRan = null
        return
      case 'stopped':
        onStopped?.({ chunks: message.chunks, draws: message.draws })
        onStopped = null
        return
      case 'reset-done':
        onReset?.()
        onReset = null
        return
      case 'error':
        failure = new Error(message.error)
        rejectReady(failure)
        console.error('W-Offscreen worker failed:', message.error)
        return
    }
  })

  const arch: Architecture = {
    kind: 'w-offscreen',
    ready,
    onDraw: null,
    start: () => send({ kind: 'start' }),
    stop() {
      const stopped = new Promise<RunRecords>(resolve => { onStopped = resolve })
      send({ kind: 'stop' })
      return stopped
    },
    runChunks(n) {
      if (failure) return Promise.reject(failure)
      const done = new Promise<void>(resolve => { onRan = resolve })
      send({ kind: 'run', chunks: n })
      return done
    },
    reset() {
      const done = new Promise<void>(resolve => { onReset = resolve })
      send({ kind: 'reset' })
      return done
    },
    paint: edit => send({ kind: 'edit', edit }),
    dispose: () => port.close(),
  }
  send({ kind: 'init', config, canvas }, transfer)
  return arch
}
