import { createRenderer, type RendererId } from '../ui/renderers'
import type { RenderFrame } from '../ui/canvas-renderer'

/**
 * Worker side of the r_worker(N) microbenchmark: owns an OffscreenCanvas obtained via
 * transferControlToOffscreen(), draws once per 'draw' message and reports the draw time.
 */
export type RenderWorkerRequest =
  | { kind: 'init'; canvas: OffscreenCanvas; frame: Omit<RenderFrame, 'colorScale'> & { colorScale: RenderFrame['colorScale'] } }
  | { kind: 'draw'; seq: number; renderer: RendererId; bins?: number; sentAt: number }

export type RenderWorkerReply =
  | { kind: 'ready' }
  | { kind: 'drawn'; seq: number; drawMs: number; fillMs: number; putMs: number; startedAt: number; finishedAt: number; timeOrigin: number }
  | { kind: 'error'; error: string }

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<RenderWorkerRequest>) => void) | null
  postMessage: (message: RenderWorkerReply) => void
}

let canvas: OffscreenCanvas | null = null
let frame: RenderFrame | null = null
const renderers = new Map<string, ReturnType<typeof createRenderer>>()

scope.onmessage = event => {
  const message = event.data
  try {
    if (message.kind === 'init') {
      canvas = message.canvas
      frame = message.frame
      renderers.clear()
      scope.postMessage({ kind: 'ready' })
      return
    }
    if (!canvas || !frame) throw new Error('Render worker not initialised')
    const key = message.renderer + ':' + (message.bins ?? '')
    let renderer = renderers.get(key)
    if (!renderer) {
      renderer = createRenderer(message.renderer, { bins: message.bins })
      renderers.set(key, renderer)
    }
    const startedAt = performance.now()
    renderer.draw(canvas, frame)
    const finishedAt = performance.now()
    scope.postMessage({ kind: 'drawn', seq: message.seq, drawMs: finishedAt - startedAt,
      fillMs: renderer.lastTiming.fillMs, putMs: renderer.lastTiming.putMs, startedAt, finishedAt,
      timeOrigin: performance.timeOrigin })
  } catch (error) {
    scope.postMessage({ kind: 'error', error: String(error) })
  }
}
