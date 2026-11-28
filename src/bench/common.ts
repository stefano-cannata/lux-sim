import type { GridState } from '../types/state'

export const CANDIDATE_SIZES = [512, 768, 1024, 1216, 1248, 1280, 2048] as const
export const EARLY_STEP = 200
export const LATE_STEP = 1600

export type FieldState = { size: number; A: Float32Array; Q: Float32Array; B: Float32Array; E: Float32Array }

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export function captureState(grid: FieldState): FieldState {
  return { size: grid.size, A: grid.A.slice(), Q: grid.Q.slice(), B: grid.B.slice(), E: grid.E.slice() }
}

/** Load a captured state into a work grid (scratch buffers are fully overwritten by every step). */
export function loadState(grid: GridState, state: FieldState): void {
  grid.A.set(state.A)
  grid.Q.set(state.Q)
  grid.B.set(state.B)
  grid.E.set(state.E)
}

/** FNV-1a over the raw bytes of the four fields: a cheap determinism check for saved states. */
export function hashState(state: FieldState): string {
  let h = 0x811c9dc5
  for (const field of [state.A, state.Q, state.B, state.E]) {
    const words = new Uint32Array(field.buffer, field.byteOffset, field.length)
    for (let i = 0; i < words.length; i += 1) {
      h ^= words[i]
      h = Math.imul(h, 0x01000193)
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/** Yield to the event loop without the nested-setTimeout clamp. */
export function yieldTask(): Promise<void> {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => { channel.port1.close(); resolve() }
    channel.port2.postMessage(null)
  })
}
