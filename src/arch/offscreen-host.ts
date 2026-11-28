import { createSimCore, frameOf } from './core'
import type { LoopEnv } from './env'
import { createSerialLoop, type SerialLoop } from './serial-loop'
import type { DrawFrame, FromOffscreenWorker, ToOffscreenWorker } from './types'

/**
 * Worker side of W-Offscreen: simulation and drawing both run in the Worker, on a canvas
 * obtained with transferControlToOffscreen(). Uses the same serial loop as Main-Direct.
 * After each draw it posts a small telemetry record (draw times, drawn seq, summary).
 */
export function createOffscreenHost(
  post: (message: FromOffscreenWorker) => void,
  env: LoopEnv,
  makeDraw: (canvas: unknown) => DrawFrame,
) {
  let loop: SerialLoop | null = null
  let resetCore: (() => void) | null = null
  let enqueue: ((edit: Extract<ToOffscreenWorker, { kind: 'edit' }>['edit']) => void) | null = null

  return function handle(message: ToOffscreenWorker): void {
    switch (message.kind) {
      case 'init': {
        const core = createSimCore(message.config)
        const draw = makeDraw(message.canvas)
        loop = createSerialLoop({
          core,
          env,
          draw: () => draw(frameOf(core.grid)),
          onDraw: record => post({ kind: 'drawn', record }),
        })
        resetCore = () => core.reset()
        enqueue = edit => core.enqueue(edit)
        post({ kind: 'ready' })
        return
      }
      case 'edit':
        enqueue?.(message.edit)
        return
      case 'start':
        loop?.start()
        return
      case 'run':
        void loop?.runChunks(message.chunks).then(() => post({ kind: 'ran' }))
        return
      case 'stop':
        loop?.stop()
        post({ kind: 'stopped', chunks: loop?.chunks ?? [], draws: loop?.draws ?? [] })
        return
      case 'reset':
        resetCore?.()
        loop?.clear()
        post({ kind: 'reset-done' })
        return
    }
  }
}
