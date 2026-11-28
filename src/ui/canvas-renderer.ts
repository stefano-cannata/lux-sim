const AHL_HAZE_STOPS = [
  [8, 10, 14],
  [8, 22, 44],
  [12, 50, 96],
  [22, 102, 168],
  [94, 194, 255],
] as const

const BIOMASS_STOPS = [
  [8, 10, 14],
  [8, 34, 18],
  [16, 74, 36],
  [32, 122, 55],
  [58, 160, 78],
] as const

export const MIN_COLOR_SCALE_DIVISOR = 1e-6
export const BIOMASS_VISUAL_FLOOR = 0.16
export const BACKGROUND_RGB = [8, 10, 14] as const
export const QUORUM_GLOW_RGB = [210, 255, 118] as const
export const QUENCH_BOUNDARY_RGB = [236, 164, 76] as const

export type AColorScale =
  | { mode: 'absolute'; ceiling: number }
  | { mode: 'relative' }

function createLut(stops: readonly (readonly [number, number, number])[]): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 3)

  for (let index = 0; index < 256; index += 1) {
    const t = index / 255
    const scaled = t * (stops.length - 1)
    const left = Math.floor(scaled)
    const right = Math.min(stops.length - 1, left + 1)
    const localT = scaled - left

    for (let channel = 0; channel < 3; channel += 1) {
      const a = stops[left][channel]
      const b = stops[right][channel]
      lut[(index * 3) + channel] = Math.round(a + ((b - a) * localT))
    }
  }

  return lut
}

export function createAhlHazeLut(): Uint8ClampedArray {
  return createLut(AHL_HAZE_STOPS)
}

export function createBiomassLut(): Uint8ClampedArray {
  return createLut(BIOMASS_STOPS)
}

export const AHL_HAZE_LUT = createAhlHazeLut()
export const BIOMASS_LUT = createBiomassLut()

export function findMaxValue(signal: Float32Array): number {
  let max = 0
  for (let index = 0; index < signal.length; index += 1) {
    if (signal[index] > max) {
      max = signal[index]
    }
  }

  return Math.max(max, MIN_COLOR_SCALE_DIVISOR)
}

export function resolveAColorScaleMax(signal: Float32Array, colorScale: AColorScale): number {
  if (colorScale.mode === 'absolute') {
    return Math.max(colorScale.ceiling, MIN_COLOR_SCALE_DIVISOR)
  }

  return findMaxValue(signal)
}

function lutRgb(lut: Uint8ClampedArray, normalized: number): [number, number, number] {
  const lutIndex = Math.min(255, Math.floor(normalized * 255)) * 3

  return [lut[lutIndex], lut[lutIndex + 1], lut[lutIndex + 2]]
}

function blendChannel(base: number, top: number, alpha: number): number {
  return Math.round((base * (1 - alpha)) + (top * alpha))
}

export function resolveVisibleBiomass(normalizedBiomass: number): number {
  if (normalizedBiomass < BIOMASS_VISUAL_FLOOR) {
    return 0
  }

  const scaled = (normalizedBiomass - BIOMASS_VISUAL_FLOOR) / (1 - BIOMASS_VISUAL_FLOOR)

  return Math.min(1, scaled ** 0.28)
}

export function isQuenchBoundary(e: Float32Array, size: number, index: number): boolean {
  if (e[index] <= 0) {
    return false
  }

  const x = index % size
  const y = Math.floor(index / size)
  const north = y === 0 ? 0 : e[((y - 1) * size) + x]
  const south = y === size - 1 ? 0 : e[((y + 1) * size) + x]
  const west = x === 0 ? 0 : e[(y * size) + x - 1]
  const east = x === size - 1 ? 0 : e[(y * size) + x + 1]

  return north <= 0 || south <= 0 || west <= 0 || east <= 0
}

export function isDottedBoundaryPixel(size: number, index: number): boolean {
  const x = index % size
  const y = Math.floor(index / size)

  return ((x + y) % 6) < 3
}

export type RenderFrame = {
  size: number
  A: Float32Array
  B: Float32Array
  Q: Float32Array
  E: Float32Array
  colorScale: AColorScale
  showAhlHaze: boolean
  showQuorumGlow: boolean
  showQuenchBoundary: boolean
}

/** Original (R0) per-pixel colour mapping, writing RGBA bytes into `data`. */
export function fillPixelsR0(data: Uint8ClampedArray, frame: RenderFrame): void {
  const { size, A: signal, B: biomass, Q: q, E: e, colorScale, showAhlHaze, showQuorumGlow, showQuenchBoundary } = frame
  const signalMax = resolveAColorScaleMax(signal, colorScale)
  const biomassMax = findMaxValue(biomass)

  for (let index = 0; index < signal.length; index += 1) {
    const offset = index * 4
    const normalizedAhl = Math.min(1, signal[index] / signalMax)
    const visibleAhl = normalizedAhl <= 0 ? 0 : Math.max(0.08, normalizedAhl ** 0.42)
    const normalizedBiomass = Math.min(1, biomass[index] / biomassMax)
    const visibleBiomass = resolveVisibleBiomass(normalizedBiomass)
    let red: number = BACKGROUND_RGB[0]
    let green: number = BACKGROUND_RGB[1]
    let blue: number = BACKGROUND_RGB[2]

    if (showAhlHaze && visibleAhl > 0) {
      const [ahlRed, ahlGreen, ahlBlue] = lutRgb(AHL_HAZE_LUT, visibleAhl)
      const ahlAlpha = Math.min(0.86, 0.2 + (visibleAhl * 0.66))
      red = blendChannel(red, ahlRed, ahlAlpha)
      green = blendChannel(green, ahlGreen, ahlAlpha)
      blue = blendChannel(blue, ahlBlue, ahlAlpha)
    }

    if (visibleBiomass > 0) {
      const [biomassRed, biomassGreen, biomassBlue] = lutRgb(BIOMASS_LUT, visibleBiomass)
      const biomassAlpha = Math.min(0.98, 0.42 + (visibleBiomass * 0.56))
      red = blendChannel(red, biomassRed, biomassAlpha)
      green = blendChannel(green, biomassGreen, biomassAlpha)
      blue = blendChannel(blue, biomassBlue, biomassAlpha)
    }

    if (showQuorumGlow) {
      const glow = Math.max(0, Math.min(1, q[index])) * visibleBiomass

      if (glow > 0) {
        red = Math.min(255, red + Math.round(QUORUM_GLOW_RGB[0] * glow * 0.72))
        green = Math.min(255, green + Math.round(QUORUM_GLOW_RGB[1] * glow * 0.76))
        blue = Math.min(255, blue + Math.round(QUORUM_GLOW_RGB[2] * glow * 0.38))
      }
    }

    if (showQuenchBoundary && isQuenchBoundary(e, size, index) && isDottedBoundaryPixel(size, index)) {
      red = blendChannel(red, QUENCH_BOUNDARY_RGB[0], 0.9)
      green = blendChannel(green, QUENCH_BOUNDARY_RGB[1], 0.9)
      blue = blendChannel(blue, QUENCH_BOUNDARY_RGB[2], 0.9)
    }

    data[offset + 0] = red
    data[offset + 1] = green
    data[offset + 2] = blue
    data[offset + 3] = 255
  }
}

/**
 * R0: the original renderer. Resets the canvas (which clears the 2D context) and
 * allocates a fresh ImageData on every frame.
 */
export function renderFrame(
  canvas: HTMLCanvasElement,
  size: number,
  signal: Float32Array,
  colorScale: AColorScale,
  biomass: Float32Array,
  q: Float32Array,
  e: Float32Array,
  showAhlHaze: boolean,
  showQuorumGlow: boolean,
  showQuenchBoundary: boolean = false,
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Missing 2D context')
  }

  canvas.width = size
  canvas.height = size

  const image = ctx.createImageData(size, size)
  fillPixelsR0(image.data, { size, A: signal, B: biomass, Q: q, E: e, colorScale,
    showAhlHaze, showQuorumGlow, showQuenchBoundary })
  ctx.putImageData(image, 0, 0)
}
