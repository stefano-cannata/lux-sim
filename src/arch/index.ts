import { createRenderer } from '../ui/renderers'
import type { ArchConfig } from './core'
import { browserEnv } from './env'
import { createMainDirect } from './main-direct'
import type { ArchKind, Architecture } from './types'
import { workerPort } from './types'
import { createWOffscreen } from './w-offscreen'
import { createWTransfer } from './w-transfer'

/**
 * Create one architecture drawing into `canvas` with the R1 renderer. For W-Offscreen
 * the canvas is transferred to the Worker, so a canvas can host only one W-Offscreen run.
 */
export function createArchitecture(kind: ArchKind, config: ArchConfig, canvas: HTMLCanvasElement): Architecture {
  const env = browserEnv()
  if (kind === 'w-offscreen') {
    const offscreen = canvas.transferControlToOffscreen()
    const worker = new Worker(new URL('./offscreen-worker.ts', import.meta.url), { type: 'module' })
    return createWOffscreen(config, offscreen, workerPort(worker), [offscreen])
  }
  const renderer = createRenderer('R1')
  const drawFrame = (frame: Parameters<typeof renderer.draw>[1]) => renderer.draw(canvas, frame)
  if (kind === 'main-direct') return createMainDirect(config, drawFrame, env)
  const worker = new Worker(new URL('./transfer-worker.ts', import.meta.url), { type: 'module' })
  return createWTransfer(config, drawFrame, workerPort(worker), env)
}

export type { ArchConfig, BrushEdit } from './core'
export type { ArchKind, Architecture } from './types'
export { ARCH_KINDS } from './types'
