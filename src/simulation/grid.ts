import type { GridState } from '../types/state'

export function createEmptyGrid(size: number): GridState {
  const cellCount = size * size

  return {
    size,
    A: new Float32Array(cellCount),
    Q: new Float32Array(cellCount),
    B: new Float32Array(cellCount),
    E: new Float32Array(cellCount),
    scratchA: new Float32Array(cellCount),
    scratchQ: new Float32Array(cellCount),
    scratchB: new Float32Array(cellCount),
  }
}
