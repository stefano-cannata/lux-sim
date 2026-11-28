import { describe, expect, it } from 'vitest'
import { fillPixelsR0, type RenderFrame } from './canvas-renderer'
import { buildR1Tables, createRenderer, exactBinFraction, fillPixelsR1 } from './renderers'
import { createEmptyGrid } from '../simulation/grid'
import { createDefaultParams } from '../simulation/params'
import { applyPreset, PRESET_OPTIONS } from '../simulation/presets'
import { stepK1 } from '../simulation/kernels'

/** Deterministic xorshift32 so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 0x100000000
  }
}

type Overlay = Pick<RenderFrame, 'showAhlHaze' | 'showQuorumGlow' | 'showQuenchBoundary'>
const OVERLAYS: Overlay[] = [
  { showAhlHaze: true, showQuorumGlow: true, showQuenchBoundary: false },
  { showAhlHaze: true, showQuorumGlow: true, showQuenchBoundary: true },
  { showAhlHaze: false, showQuorumGlow: false, showQuenchBoundary: false },
]

type FrameCase = { label: string; frame: Omit<RenderFrame, keyof Overlay> }

/** Simulated states: flat biomass (presets) and grown, non-uniform biomass (S6 + growth). */
function simulatedFrames(): FrameCase[] {
  const out: FrameCase[] = []
  const size = 96
  for (const preset of PRESET_OPTIONS) {
    for (const growthEnabled of [false, true]) {
      const params = { ...createDefaultParams(), growthEnabled }
      const grid = createEmptyGrid(size)
      applyPreset(grid, preset.id)
      let done = 0
      for (const steps of [0, 60, 400, 1500]) {
        stepK1(grid, params, steps - done)
        done = steps
        const copy = { size, A: grid.A.slice(), B: grid.B.slice(), Q: grid.Q.slice(), E: grid.E.slice() }
        const label = `${preset.id} growth=${growthEnabled} @${steps}`
        out.push({ label: label + ' absolute', frame: { ...copy, colorScale: { mode: 'absolute', ceiling: 5 } } })
        out.push({ label: label + ' relative', frame: { ...copy, colorScale: { mode: 'relative' } } })
      }
    }
  }
  return out
}

/** Synthetic fields that sweep the whole value range densely, including the biomass floor. */
function syntheticFrames(): FrameCase[] {
  const out: FrameCase[] = []
  for (let seed = 1; seed <= 4; seed += 1) {
    const r = rng(seed)
    const n = 256
    const A = new Float32Array(n * n)
    const B = new Float32Array(n * n)
    const Q = new Float32Array(n * n)
    const E = new Float32Array(n * n)
    for (let i = 0; i < A.length; i += 1) {
      A[i] = r() < 0.1 ? 0 : (r() ** 3) * 6
      B[i] = r() < 0.2 ? 0 : (seed % 2 === 0 ? 0.1 + (r() * 0.2) : r())
      Q[i] = r()
      E[i] = r() < 0.5 ? 0 : 0.2
    }
    out.push({ label: `random seed=${seed}`, frame: { size: n, A, B, Q, E, colorScale: { mode: 'absolute', ceiling: 5 } } })
  }
  return out
}

/** Histogram of absolute channel differences between R0 and R1: [0, 1, 2, >=3]. */
function channelErrors(frame: RenderFrame, bins: number): number[] {
  const n = frame.size * frame.size
  const ref = new Uint8ClampedArray(n * 4)
  const words = new Uint32Array(n)
  fillPixelsR0(ref, frame)
  fillPixelsR1(words, frame, buildR1Tables(bins))
  const got = new Uint8Array(words.buffer)
  const hist = [0, 0, 0, 0]
  for (let i = 0; i < ref.length; i += 1) hist[Math.min(3, Math.abs(ref[i] - got[i]))] += 1
  return hist
}

describe('R1 lookup-table renderer', () => {
  const simulated = simulatedFrames()
  const synthetic = syntheticFrames()

  for (const bins of [1024, 4096]) {
    it(`stays within 1/255 of R0 on every simulated frame with ${bins} bins`, () => {
      for (const { label, frame } of simulated) {
        for (const overlay of OVERLAYS) {
          const hist = channelErrors({ ...frame, ...overlay }, bins)
          expect(hist[2] + hist[3], `${label} ${JSON.stringify(overlay)}`).toBe(0)
        }
      }
    })

    // Two separately rounded terms (biomass blend, then glow) can each sit at .5 and
    // flip in the same direction, so dense adversarial sweeps allow rare 2-level errors.
    it(`keeps adversarial sweeps within 2/255 and almost always within 1/255 with ${bins} bins`, () => {
      for (const { label, frame } of synthetic) {
        for (const overlay of OVERLAYS) {
          const hist = channelErrors({ ...frame, ...overlay }, bins)
          const total = hist.reduce((a, b) => a + b, 0)
          expect(hist[3], label).toBe(0)
          expect(hist[2] / total, label).toBeLessThan(1e-4)
        }
      }
    })
  }

  it('flags only a small fraction of bins for exact evaluation at 4096 bins', () => {
    const fraction = exactBinFraction(buildR1Tables(4096))
    expect(fraction.ahl).toBeLessThan(0.1)
    expect(fraction.biomass).toBeLessThan(0.1)
  })
})

function mockCanvas() {
  const calls = { createImageData: 0, put: 0, resizes: 0 }
  let width = 0
  let height = 0
  const ctx = {
    createImageData(w: number, h: number) {
      calls.createImageData += 1
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h } as ImageData
    },
    putImageData() { calls.put += 1 },
  }
  const canvas = {
    get width() { return width }, set width(v: number) { width = v; calls.resizes += 1 },
    get height() { return height }, set height(v: number) { height = v; calls.resizes += 1 },
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement
  return { canvas, calls }
}

describe('renderer caching', () => {
  const frame: RenderFrame = { size: 8, A: new Float32Array(64), B: new Float32Array(64), Q: new Float32Array(64),
    E: new Float32Array(64), colorScale: { mode: 'absolute', ceiling: 5 }, showAhlHaze: true, showQuorumGlow: true,
    showQuenchBoundary: false }

  it('R0 resets the canvas and allocates every frame', () => {
    const { canvas, calls } = mockCanvas()
    const r = createRenderer('R0')
    for (let i = 0; i < 3; i += 1) r.draw(canvas, frame)
    expect(calls).toEqual({ createImageData: 3, put: 3, resizes: 6 })
  })

  for (const id of ['R0_cached', 'R1'] as const) {
    it(`${id} resizes and allocates only when the grid size changes`, () => {
      const { canvas, calls } = mockCanvas()
      const r = createRenderer(id)
      for (let i = 0; i < 3; i += 1) r.draw(canvas, frame)
      expect(calls).toEqual({ createImageData: 1, put: 3, resizes: 2 })
      r.draw(canvas, { ...frame, size: 4, A: new Float32Array(16), B: new Float32Array(16), Q: new Float32Array(16), E: new Float32Array(16) })
      expect(calls).toEqual({ createImageData: 2, put: 4, resizes: 4 })
    })
  }
})
