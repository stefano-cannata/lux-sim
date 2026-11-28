import { createSimCore, frameOf, type ArchConfig } from './core'
import type { LoopEnv } from './env'
import { createSerialLoop } from './serial-loop'
import type { Architecture, DrawFrame } from './types'

/**
 * Main-Direct: simulation, summary and drawing on the main thread. The renderer reads
 * the live A, Q, B, E buffers between chunks (no copy). Chunks are scheduled as
 * MessageChannel tasks and yield to the event loop before the draw.
 */
export function createMainDirect(config: ArchConfig, drawFrame: DrawFrame, env: LoopEnv): Architecture {
  const core = createSimCore(config)
  const arch: Architecture = {
    kind: 'main-direct',
    ready: Promise.resolve(),
    onDraw: null,
    start: () => loop.start(),
    stop() {
      loop.stop()
      return Promise.resolve({ chunks: loop.chunks, draws: loop.draws })
    },
    runChunks: n => loop.runChunks(n),
    reset() {
      core.reset()
      loop.clear()
      return Promise.resolve()
    },
    paint: edit => core.enqueue(edit),
    dispose: () => loop.stop(),
  }
  const loop = createSerialLoop({
    core,
    env,
    draw: () => drawFrame(frameOf(core.grid)),
    onDraw: record => arch.onDraw?.(record),
  })
  return arch
}
