import { describe, expect, it } from 'vitest'
import {
  createAhlHazeLut,
  createBiomassLut,
  findMaxValue,
  renderFrame,
  resolveAColorScaleMax,
} from './canvas-renderer'

describe('canvas renderer helpers', () => {
  it('finds the max without spreading large arrays', () => {
    const signal = new Float32Array([0, 0.5, 2, 1])

    expect(findMaxValue(signal)).toBe(2)
  })

  it('clamps an all-zero signal to epsilon', () => {
    expect(findMaxValue(new Float32Array([0, 0, 0]))).toBe(1e-6)
  })

  it('creates 256-color visual LUTs', () => {
    expect(createAhlHazeLut().length).toBe(256 * 3)
    expect(createBiomassLut().length).toBe(256 * 3)
  })

  it('uses the configured ceiling in absolute mode', () => {
    const signal = new Float32Array([0, 0.5, 2, 1])

    expect(resolveAColorScaleMax(signal, { mode: 'absolute', ceiling: 2 })).toBe(2)
  })

  it('uses the frame maximum in relative mode', () => {
    const signal = new Float32Array([0, 0.5, 2, 1])

    expect(resolveAColorScaleMax(signal, { mode: 'relative' })).toBe(2)
  })

  it('clamps non-positive absolute ceilings to epsilon', () => {
    const signal = new Float32Array([1])

    expect(resolveAColorScaleMax(signal, { mode: 'absolute', ceiling: 0 })).toBe(1e-6)
  })
})

function createMockCanvas() {
  let lastImage: ImageData | null = null
  const ctx = {
    createImageData(width: number, height: number) {
      return {
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      } as ImageData
    },
    putImageData(image: ImageData) {
      lastImage = image
    },
  } as unknown as Pick<CanvasRenderingContext2D, 'createImageData' | 'putImageData'>

  const canvas = {
    width: 0,
    height: 0,
    getContext(contextId: string) {
      return contextId === '2d' ? (ctx as CanvasRenderingContext2D) : null
    },
  } as HTMLCanvasElement

  return {
    canvas,
    readPixel(index = 0) {
      if (!lastImage) {
        throw new Error('No image rendered')
      }

      const offset = index * 4

      return Array.from(lastImage.data.slice(offset, offset + 4))
    },
  }
}

function lutColor(lut: Uint8ClampedArray, normalized: number): number[] {
  const lutIndex = Math.min(255, Math.floor(normalized * 255)) * 3

  return [lut[lutIndex], lut[lutIndex + 1], lut[lutIndex + 2], 255]
}

describe('renderFrame', () => {
  it('renders biomass as the primary visible layer', () => {
    const { canvas, readPixel } = createMockCanvas()
    const expectedBiomass = lutColor(createBiomassLut(), 1)

    renderFrame(
      canvas,
      1,
      new Float32Array([0]),
      { mode: 'absolute', ceiling: 2 },
      new Float32Array([1]),
      new Float32Array([0]),
      new Float32Array([0]),
      false,
      false,
    )

    const pixel = readPixel()
    expect(pixel[0]).toBeGreaterThan(expectedBiomass[0] - 12)
    expect(pixel[1]).toBeGreaterThan(expectedBiomass[1] - 12)
    expect(pixel[2]).toBeGreaterThan(expectedBiomass[2] - 12)
    expect(pixel[3]).toBe(255)
  })

  it('uses the configured absolute ceiling for the AHL haze', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([1]),
      { mode: 'absolute', ceiling: 2 },
      new Float32Array([0]),
      new Float32Array([0]),
      new Float32Array([0]),
      true,
      false,
    )

    const halfHazePixel = readPixel()

    renderFrame(
      canvas,
      1,
      new Float32Array([2]),
      { mode: 'absolute', ceiling: 2 },
      new Float32Array([0]),
      new Float32Array([0]),
      new Float32Array([0]),
      true,
      false,
    )

    const fullHazePixel = readPixel()

    expect(halfHazePixel[2]).toBeLessThan(fullHazePixel[2])
    expect(halfHazePixel[3]).toBe(255)
  })

  it('keeps relative AHL mode aligned with the frame maximum', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([1]),
      { mode: 'relative' },
      new Float32Array([0]),
      new Float32Array([0]),
      new Float32Array([0]),
      true,
      false,
    )

    const pixel = readPixel()
    expect(pixel[2]).toBeGreaterThan(pixel[0])
  })

  it('suppresses low-density biomass edge bleed in biomass-only view', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      2,
      new Float32Array([0, 0, 0, 0]),
      { mode: 'absolute', ceiling: 1 },
      new Float32Array([0.08, 1, 0, 0]),
      new Float32Array([0, 0, 0, 0]),
      new Float32Array([0, 0, 0, 0]),
      false,
      false,
    )

    expect(readPixel(0)).toEqual([8, 10, 14, 255])
    expect(readPixel(1)[1]).toBeGreaterThan(120)
  })

  it('handles non-positive absolute ceilings without NaN color output', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([1]),
      { mode: 'absolute', ceiling: 0 },
      new Float32Array([0]),
      new Float32Array([0]),
      new Float32Array([0]),
      true,
      false,
    )

    expect(readPixel().every(Number.isFinite)).toBe(true)
  })
})

describe('renderFrame quorum glow', () => {
  it('leaves active empty space unglowed', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([0]),
      { mode: 'absolute', ceiling: 1 },
      new Float32Array([0]),
      new Float32Array([1]),
      new Float32Array([0]),
      false,
      true,
    )

    expect(readPixel()).toEqual([8, 10, 14, 255])
  })

  it('adds a warm glow only over biomass when quorum is enabled', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([0]),
      { mode: 'absolute', ceiling: 1 },
      new Float32Array([1]),
      new Float32Array([1]),
      new Float32Array([0]),
      false,
      false,
    )

    const inactivePixel = readPixel()

    renderFrame(
      canvas,
      1,
      new Float32Array([0]),
      { mode: 'absolute', ceiling: 1 },
      new Float32Array([1]),
      new Float32Array([1]),
      new Float32Array([0]),
      false,
      true,
    )

    const pixel = readPixel()

    expect(pixel[0]).toBeGreaterThan(inactivePixel[0])
    expect(pixel[1]).toBeGreaterThan(inactivePixel[1])
    expect(pixel[2]).toBeGreaterThan(inactivePixel[2])
    expect(pixel[1]).toBeGreaterThan(220)
  })
})

describe('renderFrame quenching boundary', () => {
  it('draws quenching as a dotted boundary instead of a filled field', () => {
    const { canvas, readPixel } = createMockCanvas()

    renderFrame(
      canvas,
      1,
      new Float32Array([0]),
      { mode: 'absolute', ceiling: 1 },
      new Float32Array([0]),
      new Float32Array([0]),
      new Float32Array([1]),
      false,
      false,
      true,
    )

    const pixel = readPixel()
    expect(pixel[0]).toBeGreaterThan(pixel[2])
    expect(pixel[1]).toBeGreaterThan(100)
  })
})
