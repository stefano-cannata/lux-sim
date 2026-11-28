import {
  AHL_HAZE_LUT,
  BACKGROUND_RGB,
  BIOMASS_LUT,
  BIOMASS_VISUAL_FLOOR,
  fillPixelsR0,
  findMaxValue,
  QUENCH_BOUNDARY_RGB,
  QUORUM_GLOW_RGB,
  resolveAColorScaleMax,
  type RenderFrame,
} from './canvas-renderer'

/**
 * Renderer ladder for experiment E3.
 *
 * - R0         original: canvas resize (context reset) + new ImageData every frame.
 * - R0_cached  identical pixel math; resizes only when the grid size changes and
 *              reuses one ImageData.
 * - R1         R0_cached + lookup tables for the two per-pixel powers (`** 0.42`,
 *              `** 0.28`) and their blends, written as packed 32-bit pixels.
 *
 * R1 accuracy: the original mapping indexes a 256-entry colour LUT with
 * `floor(v * 255)`, so colour is a step function of the field value. A uniform table
 * bin that straddles one of those steps cannot be approximated by one value, so such
 * bins are flagged and their pixels evaluated exactly. Within every other bin the
 * colour varies by well under one 8-bit level (biomass bins whose visibility varies
 * by more than 0.25/255 are also exact), which is what keeps the maximum
 * channel error within 1/255 (verified by renderers.test.ts).
 */
export type RendererId = 'R0' | 'R0_cached' | 'R1'
export const RENDERER_IDS: readonly RendererId[] = ['R0', 'R0_cached', 'R1']
export const DEFAULT_R1_BINS = 4096

export type DrawTarget = HTMLCanvasElement | OffscreenCanvas
type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
const OPAQUE = 0xff000000
const BG_R = BACKGROUND_RGB[0]
const BG_G = BACKGROUND_RGB[1]
const BG_B = BACKGROUND_RGB[2]
const FLOOR = BIOMASS_VISUAL_FLOOR
const ONE_MINUS_FLOOR = 1 - FLOOR
/** Largest change of biomass visibility tolerated inside one table bin. */
const VISIBILITY_TOLERANCE = 0.25 / 255

function visibleAhl(x: number): number {
  return x <= 0 ? 0 : Math.max(0.08, x ** 0.42)
}

function visibleBiomassFromScaled(u: number): number {
  return Math.min(1, u ** 0.28)
}

function lutIndex(v: number): number {
  return Math.min(255, Math.floor(v * 255))
}

export type R1Tables = {
  bins: number
  /** Colour after blending the AHL haze over the background, per bin of x in [0, 1]. */
  ahlR: Uint8Array
  ahlG: Uint8Array
  ahlB: Uint8Array
  ahlExact: Uint8Array
  /** Biomass visibility and blend terms, per bin of u = (nb - floor) / (1 - floor). */
  bioVisible: Float64Array
  bioKeep: Float64Array
  bioR: Float64Array
  bioG: Float64Array
  bioB: Float64Array
  bioExact: Uint8Array
}

/**
 * Build tables with `bins` uniform bins over [0, 1); entry `bins` holds the value at
 * exactly 1. A bin is marked exact when the 256-entry colour index differs between
 * its two ends (or, for bin 0, when the end point itself is a discontinuity).
 */
export function buildR1Tables(bins: number): R1Tables {
  if (!Number.isInteger(bins) || bins < 2) throw new Error('bins must be an integer >= 2')
  const n = bins + 1
  const t: R1Tables = {
    bins,
    ahlR: new Uint8Array(n), ahlG: new Uint8Array(n), ahlB: new Uint8Array(n), ahlExact: new Uint8Array(n),
    bioVisible: new Float64Array(n), bioKeep: new Float64Array(n),
    bioR: new Float64Array(n), bioG: new Float64Array(n), bioB: new Float64Array(n), bioExact: new Uint8Array(n),
  }
  for (let j = 0; j <= bins; j += 1) {
    const lo = Math.max(j / bins, Number.MIN_VALUE)
    const hi = Math.min(1, (j + 1) / bins)
    const rep = j < bins ? (j + 0.5) / bins : 1

    const va = visibleAhl(rep)
    const ka = lutIndex(va) * 3
    const aa = Math.min(0.86, 0.2 + (va * 0.66))
    t.ahlR[j] = Math.round((BG_R * (1 - aa)) + (AHL_HAZE_LUT[ka] * aa))
    t.ahlG[j] = Math.round((BG_G * (1 - aa)) + (AHL_HAZE_LUT[ka + 1] * aa))
    t.ahlB[j] = Math.round((BG_B * (1 - aa)) + (AHL_HAZE_LUT[ka + 2] * aa))
    t.ahlExact[j] = j < bins && lutIndex(visibleAhl(lo)) !== lutIndex(visibleAhl(hi)) ? 1 : 0

    const vb = visibleBiomassFromScaled(rep)
    const kb = lutIndex(vb) * 3
    const ab = Math.min(0.98, 0.42 + (vb * 0.56))
    t.bioVisible[j] = vb
    t.bioKeep[j] = 1 - ab
    t.bioR[j] = BIOMASS_LUT[kb] * ab
    t.bioG[j] = BIOMASS_LUT[kb + 1] * ab
    t.bioB[j] = BIOMASS_LUT[kb + 2] * ab
    // Bin 0 contains u -> 0+, where visibility jumps from 0 to a large alpha. Bins where
    // visibility itself still varies noticeably are also exact, because the quorum glow
    // scales linearly with it and would otherwise stack a second rounding error.
    const vbLo = visibleBiomassFromScaled(lo)
    const vbHi = visibleBiomassFromScaled(hi)
    t.bioExact[j] = j === 0 || (j < bins && (lutIndex(vbLo) !== lutIndex(vbHi) || vbHi - vbLo > VISIBILITY_TOLERANCE)) ? 1 : 0
  }
  return t
}

/** Fraction of bins that fall back to exact evaluation (diagnostic). */
export function exactBinFraction(t: R1Tables): { ahl: number; biomass: number } {
  let a = 0
  let b = 0
  for (let j = 0; j <= t.bins; j += 1) { a += t.ahlExact[j]; b += t.bioExact[j] }
  return { ahl: a / (t.bins + 1), biomass: b / (t.bins + 1) }
}

/** R1 per-pixel mapping, writing packed little-endian RGBA (0xAABBGGRR) words. */
export function fillPixelsR1(out: Uint32Array, frame: RenderFrame, t: R1Tables): void {
  if (!LITTLE_ENDIAN) throw new Error('R1 requires a little-endian platform')
  const { size, A, B, Q, E, colorScale, showAhlHaze, showQuorumGlow, showQuenchBoundary } = frame
  const signalMax = resolveAColorScaleMax(A, colorScale)
  const biomassMax = findMaxValue(B)
  const bins = t.bins
  const { ahlR, ahlG, ahlB, ahlExact, bioVisible, bioKeep, bioR, bioG, bioB, bioExact } = t
  const glowR = QUORUM_GLOW_RGB[0]
  const glowG = QUORUM_GLOW_RGB[1]
  const glowB = QUORUM_GLOW_RGB[2]
  const last = size - 1

  for (let y = 0; y < size; y += 1) {
    const row = y * size
    for (let x = 0; x < size; x += 1) {
      const index = row + x
      let red: number = BG_R
      let green: number = BG_G
      let blue: number = BG_B

      const a = A[index]
      if (showAhlHaze && a > 0) {
        const xa = Math.min(1, a / signalMax)
        const j = xa >= 1 ? bins : (xa * bins) | 0
        if (ahlExact[j] === 0) {
          red = ahlR[j]
          green = ahlG[j]
          blue = ahlB[j]
        } else {
          const va = visibleAhl(xa)
          const k = lutIndex(va) * 3
          const alpha = Math.min(0.86, 0.2 + (va * 0.66))
          red = Math.round((red * (1 - alpha)) + (AHL_HAZE_LUT[k] * alpha))
          green = Math.round((green * (1 - alpha)) + (AHL_HAZE_LUT[k + 1] * alpha))
          blue = Math.round((blue * (1 - alpha)) + (AHL_HAZE_LUT[k + 2] * alpha))
        }
      }

      const b = B[index]
      let vb = 0
      if (b > 0) {
        const nb = Math.min(1, b / biomassMax)
        if (nb >= FLOOR) {
          const u = (nb - FLOOR) / ONE_MINUS_FLOOR
          const j = u >= 1 ? bins : (u * bins) | 0
          if (bioExact[j] === 0) {
            vb = bioVisible[j]
            const keep = bioKeep[j]
            red = Math.round((red * keep) + bioR[j])
            green = Math.round((green * keep) + bioG[j])
            blue = Math.round((blue * keep) + bioB[j])
          } else {
            vb = visibleBiomassFromScaled(u)
            if (vb > 0) {
              const k = lutIndex(vb) * 3
              const alpha = Math.min(0.98, 0.42 + (vb * 0.56))
              red = Math.round((red * (1 - alpha)) + (BIOMASS_LUT[k] * alpha))
              green = Math.round((green * (1 - alpha)) + (BIOMASS_LUT[k + 1] * alpha))
              blue = Math.round((blue * (1 - alpha)) + (BIOMASS_LUT[k + 2] * alpha))
            }
          }
        }
      }

      if (showQuorumGlow && vb > 0) {
        const glow = Math.max(0, Math.min(1, Q[index])) * vb
        if (glow > 0) {
          red = Math.min(255, red + Math.round(glowR * glow * 0.72))
          green = Math.min(255, green + Math.round(glowG * glow * 0.76))
          blue = Math.min(255, blue + Math.round(glowB * glow * 0.38))
        }
      }

      if (showQuenchBoundary && E[index] > 0 && ((x + y) % 6) < 3) {
        const north = y === 0 ? 0 : E[index - size]
        const south = y === last ? 0 : E[index + size]
        const west = x === 0 ? 0 : E[index - 1]
        const east = x === last ? 0 : E[index + 1]
        if (north <= 0 || south <= 0 || west <= 0 || east <= 0) {
          red = Math.round((red * (1 - 0.9)) + (QUENCH_BOUNDARY_RGB[0] * 0.9))
          green = Math.round((green * (1 - 0.9)) + (QUENCH_BOUNDARY_RGB[1] * 0.9))
          blue = Math.round((blue * (1 - 0.9)) + (QUENCH_BOUNDARY_RGB[2] * 0.9))
        }
      }

      out[index] = OPAQUE | (blue << 16) | (green << 8) | red
    }
  }
}

/** Per-draw phase timing in ms: canvas/ImageData setup, pixel fill, putImageData. */
export type DrawTiming = { setupMs: number; fillMs: number; putMs: number }
export type Renderer = {
  readonly id: RendererId
  draw: (canvas: DrawTarget, frame: RenderFrame) => void
  /** Phase split of the most recent draw (three extra performance.now() reads per draw). */
  readonly lastTiming: DrawTiming
}

function context2d(canvas: DrawTarget): Context2D {
  const ctx = canvas.getContext('2d') as Context2D | null
  if (!ctx) throw new Error('Missing 2D context')
  return ctx
}

/** Create a renderer that owns its per-canvas caches (R0 keeps none, by design). */
export function createRenderer(id: RendererId, options: { bins?: number } = {}): Renderer {
  const lastTiming: DrawTiming = { setupMs: 0, fillMs: 0, putMs: 0 }
  if (id === 'R0') {
    return {
      id,
      lastTiming,
      draw(canvas, frame) {
        const t0 = performance.now()
        const ctx = context2d(canvas)
        canvas.width = frame.size
        canvas.height = frame.size
        const image = ctx.createImageData(frame.size, frame.size)
        const t1 = performance.now()
        fillPixelsR0(image.data, frame)
        const t2 = performance.now()
        ctx.putImageData(image, 0, 0)
        const t3 = performance.now()
        lastTiming.setupMs = t1 - t0
        lastTiming.fillMs = t2 - t1
        lastTiming.putMs = t3 - t2
      },
    }
  }

  const tables = id === 'R1' ? buildR1Tables(options.bins ?? DEFAULT_R1_BINS) : null
  let cachedCanvas: DrawTarget | null = null
  let ctx: Context2D | null = null
  let image: ImageData | null = null
  let words: Uint32Array | null = null

  return {
    id,
    lastTiming,
    draw(canvas, frame) {
      const t0 = performance.now()
      const size = frame.size
      if (canvas !== cachedCanvas) {
        cachedCanvas = canvas
        ctx = context2d(canvas)
        image = null
      }
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = size
        canvas.height = size
      }
      if (!image || image.width !== size) {
        image = ctx!.createImageData(size, size)
        words = new Uint32Array(image.data.buffer, image.data.byteOffset, size * size)
      }
      const t1 = performance.now()
      if (tables) fillPixelsR1(words!, frame, tables)
      else fillPixelsR0(image.data, frame)
      const t2 = performance.now()
      ctx!.putImageData(image, 0, 0)
      const t3 = performance.now()
      lastTiming.setupMs = t1 - t0
      lastTiming.fillMs = t2 - t1
      lastTiming.putMs = t3 - t2
    },
  }
}
