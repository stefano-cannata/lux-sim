import type { EngineSummary } from '../simulation/engine'
import type { RenderFrame } from '../ui/canvas-renderer'
import type { ArchConfig, BrushEdit } from './core'
import type { ChunkRecord, DrawRecord, RunRecords } from './env'

export type ArchKind = 'main-direct' | 'w-transfer' | 'w-offscreen'
export const ARCH_KINDS: readonly ArchKind[] = ['main-direct', 'w-transfer', 'w-offscreen']

export type DrawFrame = (frame: RenderFrame) => void

/** Main-thread handle of one execution architecture. */
export type Architecture = {
  readonly kind: ArchKind
  /** Resolves once the start state is built (preset + pre-advance) in the owning thread. */
  readonly ready: Promise<void>
  /** Start paced playback under the common policy. */
  start: () => void
  /** Stop playback; resolves with the chunk records (owning thread) and draw records (drawing thread). */
  stop: () => Promise<RunRecords>
  /** Unpaced: run exactly `n` chunks and resolve after the state of the last one has been drawn. */
  runChunks: (n: number) => Promise<void>
  /** Restore the start state and clear records (only while stopped). */
  reset: () => Promise<void>
  /** Queue a brush edit; it is applied at the next chunk boundary of the simulation thread. */
  paint: (edit: BrushEdit) => void
  /** Called on the main thread for every completed draw (W-Offscreen: when its telemetry arrives). */
  onDraw: ((record: DrawRecord) => void) | null
  dispose: () => void
}

/** Minimal message endpoint: a real Worker in the browser, an in-process pair in tests. */
export type Port = {
  post: (message: unknown, transfer?: Transferable[]) => void
  listen: (handler: (message: unknown) => void) => void
  close: () => void
}

export function workerPort(worker: Worker): Port {
  return {
    post: (message, transfer) => worker.postMessage(message, transfer ?? []),
    listen: handler => { worker.onmessage = event => handler(event.data) },
    close: () => worker.terminate(),
  }
}

export type Fields = { size: number; A: Float32Array; Q: Float32Array; B: Float32Array; E: Float32Array }

export type ToTransferWorker =
  | { kind: 'init'; config: ArchConfig }
  | { kind: 'start' }
  | { kind: 'stop' }
  | { kind: 'run'; chunks: number }
  | { kind: 'reset' }
  | { kind: 'edit'; edit: BrushEdit }
  | ({ kind: 'release'; slot: number } & Fields)

export type TransferFrame = { kind: 'frame'; slot: number; chunk: number; appliedSeq: number; summary: EngineSummary } & Fields

export type FromTransferWorker =
  | { kind: 'ready' }
  | TransferFrame
  | { kind: 'stopped'; chunks: ChunkRecord[] }
  | { kind: 'reset-done' }
  | { kind: 'error'; error: string }

export type ToOffscreenWorker =
  | { kind: 'init'; config: ArchConfig; canvas: unknown }
  | { kind: 'start' }
  | { kind: 'stop' }
  | { kind: 'run'; chunks: number }
  | { kind: 'reset' }
  | { kind: 'edit'; edit: BrushEdit }

export type FromOffscreenWorker =
  | { kind: 'ready' }
  | { kind: 'drawn'; record: DrawRecord }
  | { kind: 'ran' }
  | { kind: 'stopped'; chunks: ChunkRecord[]; draws: DrawRecord[] }
  | { kind: 'reset-done' }
  | { kind: 'error'; error: string }
