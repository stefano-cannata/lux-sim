import { summarizeGrid } from '../simulation/engine'
import { createEmptyGrid } from '../simulation/grid'
import { KERNELS, type KernelId } from '../simulation/kernels'
import { createDefaultParams } from '../simulation/params'
import { applyPreset } from '../simulation/presets'
import type { RenderFrame } from '../ui/canvas-renderer'
import { buildR1Tables, createRenderer, exactBinFraction, type RendererId } from '../ui/renderers'
import type { PresetId } from '../types/state'
import {
  CANDIDATE_SIZES, captureState, EARLY_STEP, hashState, LATE_STEP, loadState, median, yieldTask, type FieldState,
} from './common'
import type { RenderWorkerReply, RenderWorkerRequest } from './render-worker'

declare const __SOURCE_INFO__: unknown

/**
 * E2/E3 calibration microbenchmark (`/?bench=micro`).
 *
 * For every candidate grid size it measures, on saved early (step 200) and late
 * (step 1600) states: c(N) per kernel, s(N), p(N) (pooled A,Q copy), the draft's
 * 4-field snapshot copy, r_main(N) per renderer and r_worker(N) on an OffscreenCanvas.
 * Variant order is rotated every round so slow drifts do not favour one variant.
 */
type RenderVariant = { renderer: RendererId; bins?: number; label: string }
const RENDER_VARIANTS: RenderVariant[] = [
  { renderer: 'R0', label: 'R0' },
  { renderer: 'R0_cached', label: 'R0_cached' },
  { renderer: 'R1', bins: 1024, label: 'R1_1024' },
  { renderer: 'R1', bins: 4096, label: 'R1_4096' },
]
const WORKER_VARIANTS = RENDER_VARIANTS.filter(v => v.renderer !== 'R0')
const KERNEL_ORDER: KernelId[] = ['K0', 'K0_noPow', 'K1']

type SizeResult = {
  size: number
  stateHashes: { early: string; late: string }
  stateGenerationMs: number
  kernelSteps: Record<string, number>
  kernels: Record<KernelId, { early: number[]; late: number[] }>
  summary: number[]
  pooledCopy: number[]
  draftCopy: number[]
  renderMain: Record<string, number[]>
  renderWorker: Record<string, number[]>
  workerRoundTrip: Record<string, number[]>
  /** Phase split per draw: { setup, fill, put } sample arrays per variant. */
  renderMainSplit: Record<string, { setup: number[]; fill: number[]; put: number[] }>
  renderWorkerSplit: Record<string, { fill: number[]; put: number[] }>
}

export type MicroBenchResult = {
  kind: 'micro'
  source: unknown
  recordedAt: string
  userAgent: string
  hardwareConcurrency: number
  devicePixelRatio: number
  crossOriginIsolated: boolean
  config: { sizes: number[]; rounds: number; drawsPerRound: number; preset: PresetId; earlyStep: number; lateStep: number }
  lut: Record<string, { ahl: number; biomass: number }>
  sizes: SizeResult[]
  visibilityChanges: number
  powProbeNsPerElement: Record<string, Record<string, number>>
}

type Status = { status: 'running' | 'done' | 'error'; progress: string; result?: MicroBenchResult; error?: string }
const w = window as unknown as { __bench: Status }

function nextFrame(): Promise<number> {
  return new Promise(resolve => requestAnimationFrame(resolve))
}

function frameOf(state: FieldState): RenderFrame {
  return { size: state.size, A: state.A, B: state.B, Q: state.Q, E: state.E,
    colorScale: { mode: 'absolute', ceiling: 5 }, showAhlHaze: true, showQuorumGlow: true, showQuenchBoundary: false }
}

/** Time `body` repeated until at least `targetMs` elapsed; returns ms per repetition. */
function timeRepeated(body: () => void, targetMs: number): number {
  let reps = 0
  const start = performance.now()
  let now = start
  do { body(); reps += 1; now = performance.now() } while (now - start < targetMs)
  return (now - start) / reps
}

/**
 * Time-boxed probe for the K0 drift mechanism: cost of `x ** n` versus `(x*x)*(x*x)` as a
 * function of the value class, with and without the kernel's `Math.max(0, .)` in front.
 * Returns ns per element (median of `rounds`).
 */
function powProbe(n: number, rounds: number): Record<string, Record<string, number>> {
  const len = 1 << 20
  const classes: Record<string, Float32Array> = {
    zeros: new Float32Array(len),
    positive: new Float32Array(len).map((_, i) => 0.01 + ((i * 2654435761) % 1000) / 500),
    tiny: new Float32Array(len).map((_, i) => 1e-30 * (1 + ((i * 2654435761) % 1000))),
    subnormalF32: new Float32Array(len).map((_, i) => 1e-44 * (1 + ((i * 2654435761) % 1000))),
  }
  const loops: Record<string, (src: Float32Array, k: number) => number> = {
    pow: (src, k) => { let sum = 0; for (let i = 0; i < src.length; i += 1) sum += src[i] ** k; return sum },
    mul: (src) => { let sum = 0; for (let i = 0; i < src.length; i += 1) { const x = src[i]; const x2 = x * x; sum += x2 * x2 } return sum },
    powAfterMax: (src, k) => { let sum = 0; for (let i = 0; i < src.length; i += 1) sum += Math.max(0, src[i] - 0.001) ** k; return sum },
    mulAfterMax: (src) => { let sum = 0; for (let i = 0; i < src.length; i += 1) { const x = Math.max(0, src[i] - 0.001); const x2 = x * x; sum += x2 * x2 } return sum },
  }
  const out: Record<string, Record<string, number>> = {}
  let sink = 0
  for (const [ln, loop] of Object.entries(loops)) {
    out[ln] = {}
    for (const [cn, src] of Object.entries(classes)) {
      sink += loop(src, n) // warm-up
      const samples: number[] = []
      for (let r = 0; r < rounds; r += 1) samples.push(timeRepeated(() => { sink += loop(src, n) }, 50) * 1e6 / len)
      out[ln][cn] = median(samples)
    }
  }
  if (sink === -1) console.log(sink)
  return out
}

export async function runMicroBench(search: URLSearchParams): Promise<void> {
  const root = document.querySelector('#app')!
  root.innerHTML = `<section style="font:14px/1.4 system-ui;padding:16px;color:#ddd;background:#111;min-height:100vh">
    <h1 style="font-size:18px">Calibration microbenchmark (E2/E3)</h1>
    <output id="bench-progress">starting…</output>
    <div id="bench-canvases" style="display:flex;gap:12px;margin:12px 0"></div>
    <pre id="bench-result" style="white-space:pre-wrap;font-size:11px"></pre></section>`
  const progressEl = root.querySelector('#bench-progress')!
  const canvases = root.querySelector('#bench-canvases')!
  const status: Status = { status: 'running', progress: 'starting' }
  w.__bench = status
  const progress = (text: string) => { status.progress = text; progressEl.textContent = text }
  let visibilityChanges = 0
  document.addEventListener('visibilitychange', () => { visibilityChanges += 1 })

  const sizes = (search.get('sizes')?.split(',').map(Number) ?? [...CANDIDATE_SIZES]).filter(n => Number.isInteger(n) && n >= 16)
  const rounds = Number(search.get('rounds') ?? 5)
  const drawsPerRound = Number(search.get('draws') ?? 12)
  const preset: PresetId = 'S1'
  const params = createDefaultParams()

  try {
    // JIT warm-up on a small grid so the first measured size is not penalised.
    progress('warm-up')
    {
      const g = createEmptyGrid(256)
      applyPreset(g, preset)
      for (const id of KERNEL_ORDER) KERNELS[id](g, params, 30)
      summarizeGrid(g, 0)
      const warmCanvas = document.createElement('canvas')
      for (const v of RENDER_VARIANTS) {
        const r = createRenderer(v.renderer, { bins: v.bins })
        for (let i = 0; i < 5; i += 1) r.draw(warmCanvas, frameOf(captureState(g)))
      }
    }

    progress('pow value-class probe')
    await yieldTask()
    const powProbeNsPerElement = powProbe(params.n, rounds)

    const results: SizeResult[] = []
    for (const size of sizes) {
      // --- Saved states (generated with K1; deterministic, verified by hash) ---
      progress(`N=${size}: generating states`)
      await yieldTask()
      const genStart = performance.now()
      const gen = createEmptyGrid(size)
      applyPreset(gen, preset)
      KERNELS.K1(gen, params, EARLY_STEP)
      const early = captureState(gen)
      KERNELS.K1(gen, params, LATE_STEP - EARLY_STEP)
      const late = captureState(gen)
      const stateGenerationMs = performance.now() - genStart
      const work = gen // reuse allocation as the work grid

      // --- c(N): kernels ---
      const kernels = { K0: { early: [], late: [] }, K0_noPow: { early: [], late: [] }, K1: { early: [], late: [] } } as SizeResult['kernels']
      const kernelSteps: Record<string, number> = {}
      for (const id of KERNEL_ORDER) {
        loadState(work, late)
        KERNELS[id](work, params, 1)
        const t0 = performance.now()
        KERNELS[id](work, params, 1)
        const est = performance.now() - t0
        kernelSteps[id] = Math.max(2, Math.min(40, Math.round(250 / Math.max(est, 0.1))))
      }
      for (let round = 0; round < rounds; round += 1) {
        for (const [label, state] of [['early', early], ['late', late]] as const) {
          for (let k = 0; k < KERNEL_ORDER.length; k += 1) {
            const id = KERNEL_ORDER[(k + round) % KERNEL_ORDER.length]
            progress(`N=${size}: kernel ${id} ${label} round ${round + 1}/${rounds}`)
            await yieldTask()
            loadState(work, state)
            const steps = kernelSteps[id]
            const t0 = performance.now()
            KERNELS[id](work, params, steps)
            kernels[id][label].push((performance.now() - t0) / steps)
          }
        }
      }

      // --- s(N), p(N), draft copy ---
      progress(`N=${size}: summary and copy costs`)
      loadState(work, late)
      const poolA = new Float32Array(size * size)
      const poolQ = new Float32Array(size * size)
      const summary: number[] = []
      const pooledCopy: number[] = []
      const draftCopy: number[] = []
      let sink = 0
      for (let round = 0; round < rounds; round += 1) {
        await yieldTask()
        summary.push(timeRepeated(() => { sink += summarizeGrid(work, 0).meanA }, 100))
        pooledCopy.push(timeRepeated(() => { poolA.set(work.A); poolQ.set(work.Q) }, 100))
        draftCopy.push(timeRepeated(() => {
          const copy = [work.A.slice(), work.Q.slice(), work.B.slice(), work.E.slice()]
          sink += copy[0].length
        }, 100))
      }
      if (sink === -1) console.log(sink)

      // --- r_main(N) ---
      const frame = frameOf(late)
      const mainCanvas = document.createElement('canvas')
      mainCanvas.style.cssText = 'width:384px;height:384px;image-rendering:pixelated'
      canvases.replaceChildren(mainCanvas)
      const renderMain: Record<string, number[]> = {}
      const renderers = RENDER_VARIANTS.map(v => ({ v, r: createRenderer(v.renderer, { bins: v.bins }) }))
      const renderMainSplit: SizeResult['renderMainSplit'] = {}
      for (const { v, r } of renderers) { r.draw(mainCanvas, frame); renderMain[v.label] = []; renderMainSplit[v.label] = { setup: [], fill: [], put: [] } }
      for (let round = 0; round < rounds; round += 1) {
        for (let k = 0; k < renderers.length; k += 1) {
          const { v, r } = renderers[(k + round) % renderers.length]
          progress(`N=${size}: main-thread draw ${v.label} round ${round + 1}/${rounds}`)
          for (let i = 0; i < drawsPerRound; i += 1) {
            await nextFrame()
            const t0 = performance.now()
            r.draw(mainCanvas, frame)
            renderMain[v.label].push(performance.now() - t0)
            renderMainSplit[v.label].setup.push(r.lastTiming.setupMs)
            renderMainSplit[v.label].fill.push(r.lastTiming.fillMs)
            renderMainSplit[v.label].put.push(r.lastTiming.putMs)
          }
        }
      }

      // --- r_worker(N) on OffscreenCanvas ---
      const workerCanvas = document.createElement('canvas')
      workerCanvas.style.cssText = mainCanvas.style.cssText
      canvases.appendChild(workerCanvas)
      const offscreen = workerCanvas.transferControlToOffscreen()
      const worker = new Worker(new URL('./render-worker.ts', import.meta.url), { type: 'module' })
      const pending = new Map<number, (reply: Extract<RenderWorkerReply, { kind: 'drawn' }>) => void>()
      let ready!: () => void
      const readyPromise = new Promise<void>(resolve => { ready = resolve })
      let workerError: string | null = null
      worker.onmessage = (event: MessageEvent<RenderWorkerReply>) => {
        const m = event.data
        if (m.kind === 'ready') ready()
        else if (m.kind === 'drawn') { pending.get(m.seq)?.(m); pending.delete(m.seq) }
        else workerError = m.error
      }
      const copy = captureState(late)
      const init: RenderWorkerRequest = { kind: 'init', canvas: offscreen, frame: frameOf(copy) }
      worker.postMessage(init, [offscreen, copy.A.buffer, copy.Q.buffer, copy.B.buffer, copy.E.buffer])
      await readyPromise
      let seq = 0
      const drawRemote = (v: RenderVariant) => new Promise<{ drawMs: number; fillMs: number; putMs: number; roundTrip: number }>((resolve, reject) => {
        const s = ++seq
        const sentAt = performance.now()
        pending.set(s, reply => resolve({ drawMs: reply.drawMs, fillMs: reply.fillMs, putMs: reply.putMs, roundTrip: performance.now() - sentAt }))
        worker.postMessage({ kind: 'draw', seq: s, renderer: v.renderer, bins: v.bins, sentAt } satisfies RenderWorkerRequest)
        setTimeout(() => { if (pending.has(s)) reject(new Error(workerError ?? 'render worker timeout')) }, 20000)
      })
      const renderWorker: Record<string, number[]> = {}
      const workerRoundTrip: Record<string, number[]> = {}
      const renderWorkerSplit: SizeResult['renderWorkerSplit'] = {}
      for (const v of WORKER_VARIANTS) { await drawRemote(v); renderWorker[v.label] = []; workerRoundTrip[v.label] = []; renderWorkerSplit[v.label] = { fill: [], put: [] } }
      for (let round = 0; round < rounds; round += 1) {
        for (let k = 0; k < WORKER_VARIANTS.length; k += 1) {
          const v = WORKER_VARIANTS[(k + round) % WORKER_VARIANTS.length]
          progress(`N=${size}: worker draw ${v.label} round ${round + 1}/${rounds}`)
          for (let i = 0; i < drawsPerRound; i += 1) {
            await nextFrame()
            const { drawMs, fillMs, putMs, roundTrip } = await drawRemote(v)
            renderWorker[v.label].push(drawMs)
            renderWorkerSplit[v.label].fill.push(fillMs)
            renderWorkerSplit[v.label].put.push(putMs)
            workerRoundTrip[v.label].push(roundTrip)
          }
        }
      }
      worker.terminate()

      const result: SizeResult = { size, stateHashes: { early: hashState(early), late: hashState(late) }, stateGenerationMs,
        kernelSteps, kernels, summary, pooledCopy, draftCopy, renderMain, renderWorker, workerRoundTrip, renderMainSplit, renderWorkerSplit }
      results.push(result)
      root.querySelector('#bench-result')!.textContent += `N=${size}: K0 ${median(kernels.K0.late).toFixed(2)} · ` +
        `K0_noPow ${median(kernels.K0_noPow.late).toFixed(2)} · K1 ${median(kernels.K1.late).toFixed(2)} ms/step · ` +
        `s ${median(summary).toFixed(2)} · p ${median(pooledCopy).toFixed(2)} · ` +
        `R0 ${median(renderMain.R0).toFixed(2)} · R1 ${median(renderMain.R1_4096).toFixed(2)} · ` +
        `R1w ${median(renderWorker.R1_4096).toFixed(2)} ms\n`
    }

    const lut: Record<string, { ahl: number; biomass: number }> = {}
    for (const bins of [1024, 4096]) lut[bins] = exactBinFraction(buildR1Tables(bins))
    status.result = {
      kind: 'micro', source: __SOURCE_INFO__, recordedAt: new Date().toISOString(), userAgent: navigator.userAgent,
      hardwareConcurrency: navigator.hardwareConcurrency, devicePixelRatio, crossOriginIsolated,
      config: { sizes, rounds, drawsPerRound, preset, earlyStep: EARLY_STEP, lateStep: LATE_STEP },
      lut, sizes: results, visibilityChanges, powProbeNsPerElement,
    }
    status.status = 'done'
    progress('done')
  } catch (error) {
    status.status = 'error'
    status.error = String(error instanceof Error ? error.stack ?? error.message : error)
    progress('error: ' + status.error)
  }
}
