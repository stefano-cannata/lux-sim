import { summarizeGrid, type EngineSummary } from '../simulation/engine'
import { createEmptyGrid } from '../simulation/grid'
import { stepK1 } from '../simulation/kernels'
import { applyPreset } from '../simulation/presets'
import type { RenderFrame } from '../ui/canvas-renderer'
import { collectDiskIndices } from '../ui/controls'
import type { GridState, ModelParams, PresetId } from '../types/state'
import { STEPS_PER_CHUNK } from './policy'

/** Everything a thread needs to build the identical starting state on its own. */
export type ArchConfig = {
  size: number
  preset: PresetId
  /** K1 steps applied to the preset before the state is captured as the start state. */
  preAdvanceSteps: number
  params: ModelParams
}

/** A brush dab. `seq` is assigned on the main thread when the pointer event arrives. */
export type BrushEdit = { seq: number; layer: 'B' | 'E'; x: number; y: number; radius: number; value: number }

type FieldCopy = { A: Float32Array; Q: Float32Array; B: Float32Array; E: Float32Array }

export type SimCore = {
  readonly grid: GridState
  readonly params: ModelParams
  readonly simTime: number
  readonly totalSteps: number
  /** Number of completed chunks since the start state. */
  readonly chunk: number
  /** Highest edit seq incorporated in the current state (0 = none). */
  readonly appliedSeq: number
  /** Incremented whenever an edit changes B or E (W-Transfer copies them only then). */
  readonly biomassRevision: number
  readonly quenchRevision: number
  readonly summary: EngineSummary
  enqueue: (edit: BrushEdit) => void
  /** Apply every queued edit in order, advance `steps` K1 steps, then summarize. */
  runChunk: (steps?: number) => void
  /** Restore the start state and clear counters and queued edits. */
  reset: () => void
}

export function createSimCore(config: ArchConfig): SimCore {
  const params = { ...config.params }
  const grid = createEmptyGrid(config.size)
  applyPreset(grid, config.preset)
  const startTime = stepK1(grid, params, config.preAdvanceSteps, 0)
  const start: FieldCopy = { A: grid.A.slice(), Q: grid.Q.slice(), B: grid.B.slice(), E: grid.E.slice() }
  const queue: BrushEdit[] = []
  let simTime = startTime
  let totalSteps = 0
  let chunk = 0
  let appliedSeq = 0
  let biomassRevision = 0
  let quenchRevision = 0
  let summary = summarizeGrid(grid, simTime)

  function apply(edit: BrushEdit): void {
    const field = edit.layer === 'B' ? grid.B : grid.E
    const cells = collectDiskIndices(grid.size, edit.x, edit.y, edit.radius)
    for (let i = 0; i < cells.length; i += 1) field[cells[i]] = edit.value
    if (edit.layer === 'B') biomassRevision += 1
    else quenchRevision += 1
    if (edit.seq > appliedSeq) appliedSeq = edit.seq
  }

  return {
    grid,
    params,
    get simTime() { return simTime },
    get totalSteps() { return totalSteps },
    get chunk() { return chunk },
    get appliedSeq() { return appliedSeq },
    get biomassRevision() { return biomassRevision },
    get quenchRevision() { return quenchRevision },
    get summary() { return summary },
    enqueue(edit) { queue.push(edit) },
    runChunk(steps = STEPS_PER_CHUNK) {
      for (let i = 0; i < queue.length; i += 1) apply(queue[i])
      queue.length = 0
      simTime = stepK1(grid, params, steps, simTime)
      totalSteps += steps
      chunk += 1
      summary = summarizeGrid(grid, simTime)
    },
    reset() {
      grid.A.set(start.A)
      grid.Q.set(start.Q)
      grid.B.set(start.B)
      grid.E.set(start.E)
      queue.length = 0
      simTime = startTime
      totalSteps = 0
      chunk = 0
      appliedSeq = 0
      // Revisions only grow, so a consumer holding an older B/E copy re-copies it.
      biomassRevision += 1
      quenchRevision += 1
      summary = summarizeGrid(grid, simTime)
    },
  }
}

/** Overlay settings used by every architecture (the same as the calibration microbenchmark). */
export const DRAW_STYLE = {
  colorScale: { mode: 'absolute', ceiling: 5 },
  showAhlHaze: true,
  showQuorumGlow: true,
  showQuenchBoundary: false,
} as const satisfies Omit<RenderFrame, 'size' | 'A' | 'B' | 'Q' | 'E'>

export function frameOf(fields: { size: number; A: Float32Array; Q: Float32Array; B: Float32Array; E: Float32Array }): RenderFrame {
  return { size: fields.size, A: fields.A, Q: fields.Q, B: fields.B, E: fields.E, ...DRAW_STYLE }
}
