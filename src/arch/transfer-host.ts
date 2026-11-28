import { createSimCore, type SimCore } from './core'
import type { ChunkRecord, LoopEnv } from './env'
import { createChunkPacer } from './policy'
import type { FromTransferWorker, ToTransferWorker, TransferFrame } from './types'

type Slot = {
  id: number
  free: boolean
  A: Float32Array
  Q: Float32Array
  B: Float32Array
  E: Float32Array
  /** Core revisions the slot's B and E copies correspond to (-1 = never copied). */
  biomassRevision: number
  quenchRevision: number
}

/**
 * Worker side of W-Transfer: owns the simulation and a pool of two output buffer sets.
 * After every chunk it copies A and Q into a free slot (B and E only when an edit has
 * changed them since that slot last held them) and transfers the slot to the main
 * thread, which draws it and transfers it back. With two slots the Worker computes
 * chunk m+1 while the main thread draws chunk m; a chunk starts only when a slot is free.
 */
export function createTransferHost(post: (message: FromTransferWorker, transfer?: Transferable[]) => void, env: LoopEnv) {
  let core: SimCore | null = null
  let slots: Slot[] = []
  const pacer = createChunkPacer()
  let generation = 0
  let running = false
  let paced = true
  let remaining = 0
  let tickPending = false
  let waitingForSlot = false
  let chunks: ChunkRecord[] = []

  function schedule(ms: number): void {
    if (tickPending) return
    tickPending = true
    const g = generation
    const run = () => {
      if (g !== generation) return
      tickPending = false
      tick()
    }
    if (ms <= 0) env.post(run)
    else env.after(ms, run)
  }

  function publish(slot: Slot, sim: SimCore): void {
    const { grid } = sim
    slot.A.set(grid.A)
    slot.Q.set(grid.Q)
    if (slot.biomassRevision !== sim.biomassRevision) {
      slot.B.set(grid.B)
      slot.biomassRevision = sim.biomassRevision
    }
    if (slot.quenchRevision !== sim.quenchRevision) {
      slot.E.set(grid.E)
      slot.quenchRevision = sim.quenchRevision
    }
    slot.free = false
    const frame: TransferFrame = { kind: 'frame', slot: slot.id, size: grid.size, A: slot.A, Q: slot.Q, B: slot.B, E: slot.E,
      chunk: sim.chunk, appliedSeq: sim.appliedSeq, summary: sim.summary }
    post(frame, [slot.A.buffer, slot.Q.buffer, slot.B.buffer, slot.E.buffer] as ArrayBuffer[])
  }

  function tick(): void {
    if (!running || !core) return
    if (!paced && remaining === 0) {
      running = false
      return
    }
    const slot = slots.find(candidate => candidate.free)
    if (!slot) {
      waitingForSlot = true
      return
    }
    const now = env.now()
    if (paced) {
      const wait = pacer.waitMs(now)
      if (wait > 0) {
        schedule(wait)
        return
      }
      pacer.begin(now)
    } else {
      remaining -= 1
    }
    core.runChunk()
    publish(slot, core)
    chunks.push({ chunk: core.chunk, tStart: now, tEnd: env.now() })
    schedule(0)
  }

  function restart(): void {
    generation += 1
    tickPending = false
    waitingForSlot = false
  }

  return function handle(message: ToTransferWorker): void {
    switch (message.kind) {
      case 'init': {
        const sim = createSimCore(message.config)
        const cells = message.config.size * message.config.size
        core = sim
        slots = [0, 1].map(id => ({ id, free: true, A: new Float32Array(cells), Q: new Float32Array(cells),
          B: new Float32Array(cells), E: new Float32Array(cells), biomassRevision: -1, quenchRevision: -1 }))
        post({ kind: 'ready' })
        return
      }
      case 'edit':
        core?.enqueue(message.edit)
        return
      case 'release': {
        const slot = slots[message.slot]
        slot.A = message.A
        slot.Q = message.Q
        slot.B = message.B
        slot.E = message.E
        slot.free = true
        if (waitingForSlot) {
          waitingForSlot = false
          schedule(0)
        }
        return
      }
      case 'start':
        restart()
        running = true
        paced = true
        pacer.reset(env.now())
        schedule(0)
        return
      case 'run':
        restart()
        running = true
        paced = false
        remaining = message.chunks
        schedule(0)
        return
      case 'stop':
        restart()
        running = false
        post({ kind: 'stopped', chunks })
        return
      case 'reset':
        core?.reset()
        chunks = []
        post({ kind: 'reset-done' })
        return
    }
  }
}
