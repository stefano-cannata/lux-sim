import { describe, expect, it } from 'vitest'
import { createDefaultParams } from '../simulation/params'
import type { RenderFrame } from '../ui/canvas-renderer'
import { createSimCore, type ArchConfig, type BrushEdit } from './core'
import type { LoopEnv } from './env'
import { createMainDirect } from './main-direct'
import { createOffscreenHost } from './offscreen-host'
import { createTransferHost } from './transfer-host'
import type { ArchKind, Architecture, Port, ToOffscreenWorker, ToTransferWorker } from './types'
import { createWOffscreen } from './w-offscreen'
import { createWTransfer } from './w-transfer'

const config: ArchConfig = { size: 32, preset: 'S1', preAdvanceSteps: 20, params: createDefaultParams() }

const testEnv: LoopEnv = {
  now: () => performance.timeOrigin + performance.now(),
  post: fn => { setTimeout(fn, 0) },
  after: (ms, fn) => { setTimeout(fn, ms) },
  frame: fn => { setTimeout(fn, 0) },
}

/** Two in-process endpoints with Worker semantics: async, ordered, transferred buffers detached. */
function portPair(): [Port, Port] {
  const handlers: [((m: unknown) => void) | null, ((m: unknown) => void) | null] = [null, null]
  const make = (self: 0 | 1): Port => ({
    post(message, transfer) {
      const copy = structuredClone(message, { transfer: transfer ?? [] })
      setTimeout(() => handlers[1 - self]?.(copy), 0)
    },
    listen(handler) { handlers[self] = handler },
    close() { handlers[self] = null },
  })
  return [make(0), make(1)]
}

type Fields4 = { A: Float32Array; Q: Float32Array; B: Float32Array; E: Float32Array }
const copyFields = (f: Fields4): Fields4 => ({ A: f.A.slice(), Q: f.Q.slice(), B: f.B.slice(), E: f.E.slice() })

function build(kind: ArchKind): { arch: Architecture; frames: Fields4[] } {
  const frames: Fields4[] = []
  const draw = (frame: RenderFrame) => { frames.push(copyFields(frame)) }
  if (kind === 'main-direct') return { arch: createMainDirect(config, draw, testEnv), frames }
  const [mainSide, workerSide] = portPair()
  if (kind === 'w-transfer') {
    const handle = createTransferHost((m, t) => workerSide.post(m, t), testEnv)
    workerSide.listen(m => handle(m as ToTransferWorker))
    return { arch: createWTransfer(config, draw, mainSide, testEnv), frames }
  }
  const handle = createOffscreenHost(m => workerSide.post(m), testEnv, () => draw)
  workerSide.listen(m => handle(m as ToOffscreenWorker))
  return { arch: createWOffscreen(config, null, mainSide), frames }
}

const paintB: BrushEdit = { seq: 1, layer: 'B', x: 5, y: 7, radius: 3, value: 1 }
const paintE: BrushEdit = { seq: 2, layer: 'E', x: 20, y: 12, radius: 4, value: 0.2 }
const eraseB: BrushEdit = { seq: 3, layer: 'B', x: 16, y: 16, radius: 5, value: 0 }

/** 10 chunks; edits arrive after chunks 1, 4 and 7, so they apply before chunks 2, 5 and 8. */
const EDIT_AFTER_CHUNK = new Map<number, BrushEdit>([[1, paintB], [4, paintE], [7, eraseB]])
const TOTAL_CHUNKS = 10

async function script(arch: Architecture): Promise<void> {
  let done = 0
  for (const [after, edit] of EDIT_AFTER_CHUNK) {
    await arch.runChunks(after - done)
    done = after
    arch.paint(edit)
  }
  await arch.runChunks(TOTAL_CHUNKS - done)
}

/** Reference state after every chunk, computed with a bare core. */
function referenceStates(): Fields4[] {
  const core = createSimCore(config)
  const states = [copyFields(core.grid)]
  for (let chunk = 1; chunk <= TOTAL_CHUNKS; chunk += 1) {
    const edit = EDIT_AFTER_CHUNK.get(chunk - 1)
    if (edit) core.enqueue(edit)
    core.runChunk()
    states.push(copyFields(core.grid))
  }
  return states
}

const bits = (field: Float32Array) => Array.from(new Uint32Array(field.buffer, field.byteOffset, field.length))

describe('integration parity of the three architectures', () => {
  const expected = referenceStates()

  it('the reference edits actually change B, E and the dynamics', () => {
    const plain = createSimCore(config)
    for (let i = 0; i < TOTAL_CHUNKS; i += 1) plain.runChunk()
    const last = expected[TOTAL_CHUNKS]
    expect(bits(last.B)).not.toEqual(bits(plain.grid.B))
    expect(bits(last.E)).not.toEqual(bits(plain.grid.E))
    expect(bits(last.A)).not.toEqual(bits(plain.grid.A))
    expect(bits(expected[7].B)).not.toEqual(bits(expected[8].B)) // the late erase
  })

  it.each(['main-direct', 'w-transfer', 'w-offscreen'] as const)(
    '%s draws bit-identical A, Q, B, E for every drawn chunk, with edits at fixed chunk boundaries, also after a reset',
    async (kind) => {
      const { arch, frames } = build(kind)
      const draws: { chunk: number; drawnSeq: number }[] = []
      arch.onDraw = record => draws.push({ chunk: record.chunk, drawnSeq: record.drawnSeq })
      try {
        await arch.ready
        for (let pass = 0; pass < 2; pass += 1) {
          if (pass === 1) {
            await arch.stop()
            await arch.reset()
          }
          draws.length = 0
          frames.length = 0
          await script(arch)
          // W-Offscreen telemetry arrives after the draw itself; wait for the last record.
          while (draws.length < frames.length) await new Promise(resolve => setTimeout(resolve, 0))
          expect(draws.length).toBe(frames.length)
          expect(draws.at(-1)).toEqual({ chunk: TOTAL_CHUNKS, drawnSeq: 3 })
          draws.forEach((draw, i) => {
            const want = expected[draw.chunk]
            for (const field of ['A', 'Q', 'B', 'E'] as const) {
              expect(bits(frames[i][field]), `pass ${pass} chunk ${draw.chunk} ${field}`).toEqual(bits(want[field]))
            }
          })
          // Each edit first appears in the draw of the chunk right after it was received.
          const firstWith = (seq: number) => draws.find(d => d.drawnSeq >= seq)!.chunk
          expect([firstWith(1), firstWith(2), firstWith(3)]).toEqual([2, 5, 8])
        }
      } finally {
        arch.dispose()
      }
    },
  )
})
