import { describe, expect, it } from 'vitest'
import { PRESET_OPTIONS } from '../simulation/presets'
import { collectDiskIndices, screenToGridCell, strokeCells } from './controls'
import { createAppShell } from './dom'
import { createSeriesBuffer } from './series-buffer'
import { bootApp } from '../test/app-harness'

describe('createAppShell', () => {
  it('creates canvas and control containers', () => {
    document.body.innerHTML = '<div id="app"></div>'

    const root = document.querySelector<HTMLDivElement>('#app')
    if (!root) {
      throw new Error('Missing test root')
    }

    const shell = createAppShell(root)

    expect(shell.canvas.tagName).toBe('CANVAS')
    expect(shell.controls.dataset.role).toBe('controls')
  })
})

describe('controls helpers', () => {
  it('spaces drag dabs at most half a radius apart, ending exactly on the target cell', () => {
    const cells = strokeCells({ x: 10, y: 10 }, { x: 30, y: 10 }, 4)
    expect(cells.at(-1)).toEqual({ x: 30, y: 10 })
    expect(cells).toHaveLength(10)
    const xs = [10, ...cells.map(c => c.x)]
    for (let i = 1; i < xs.length; i += 1) expect(xs[i] - xs[i - 1]).toBeLessThanOrEqual(2)
    expect(strokeCells({ x: 5, y: 5 }, { x: 5, y: 5 }, 4)).toEqual([])
    // A 1-cell brush still gets a dab on every cell along the way.
    expect(strokeCells({ x: 0, y: 0 }, { x: 3, y: 3 }, 1)).toHaveLength(5)
  })

  it('returns flat indices inside a brush radius', () => {
    const result = collectDiskIndices(8, 4, 4, 1)

    expect(result).toContain((4 * 8) + 4)
  })

  it('collects exactly the full-scan disk, in row-major order, from its bounding box', () => {
    const fullScan = (size: number, cx: number, cy: number, radius: number) => {
      const indices: number[] = []
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          if (((x - cx) ** 2) + ((y - cy) ** 2) <= radius * radius) indices.push((y * size) + x)
        }
      }
      return indices
    }
    const cases: [number, number, number, number][] = [
      [8, 4, 4, 1], [16, 0, 0, 5], [16, 15, 15, 5], [16, 15, 0, 3.5], [32, 10, 20, 0],
      [32, 10.5, 20.25, 4.7], [7, 3, 3, 100], [64, 31, 31, 16], [5, -3, 2, 4], [5, 2, 9, 4],
    ]
    for (const [size, cx, cy, radius] of cases) {
      expect(Array.from(collectDiskIndices(size, cx, cy, radius)), `${size} ${cx} ${cy} ${radius}`)
        .toEqual(fullScan(size, cx, cy, radius))
    }
  })

  it('drops old chart samples after reaching the cap', () => {
    const buffer = createSeriesBuffer(2)

    buffer.push(0, 1)
    buffer.push(1, 2)
    buffer.push(2, 3)

    expect(buffer.x).toEqual([1, 2])
    expect(buffer.y).toEqual([2, 3])
  })
})

describe('runtime helpers', () => {
  it('maps screen coordinates to grid coordinates', () => {
    expect(screenToGridCell(128, 512, 256, 256)).toEqual({ x: 64, y: 64 })
  })

})

describe('phase 1 control labels', () => {
  it('renders biological labels and the missing parameter sliders', async () => {
    const { cleanup } = await bootApp()

    try {
      const controls = document.querySelector<HTMLElement>('[data-role="controls"]')
      const controlsText = controls?.textContent ?? ''
      const presetOptions = Array.from(document.querySelectorAll<HTMLSelectElement>('#preset option')).map((option) =>
        option.textContent?.trim(),
      )
      const presetSelect = document.querySelector<HTMLSelectElement>('#preset')
      const presetDescription = document.querySelector<HTMLElement>('#preset-description')
      const alpha0Input = document.querySelector<HTMLInputElement>('#param-alpha0')
      const tauInput = document.querySelector<HTMLInputElement>('#param-tau')
      const nInput = document.querySelector<HTMLInputElement>('#param-n')
      const alpha0Readout = document.querySelector<HTMLElement>('[data-readout-for="param-alpha0"]')
      const tauReadout = document.querySelector<HTMLElement>('[data-readout-for="param-tau"]')
      const nReadout = document.querySelector<HTMLElement>('[data-readout-for="param-n"]')

      expect(document.querySelectorAll('[data-role="controls"]')).toHaveLength(1)
      expect(controls).not.toBeNull()

      expect(controlsText).toContain('AHL')
      expect(controlsText).toContain('Activation')
      expect(controlsText).toContain('Biomass Density')
      expect(controlsText).toContain('Basal production')
      expect(controlsText).toContain('Response time')
      expect(controlsText).toContain('Hill steepness')
      expect(presetOptions).toEqual(PRESET_OPTIONS.map(({ label }) => label))
      expect(presetDescription?.textContent).toBe(PRESET_OPTIONS[0]?.description)
      expect(alpha0Input).not.toBeNull()
      expect(tauInput).not.toBeNull()
      expect(nInput).not.toBeNull()

      presetSelect!.value = 'S5'
      presetSelect!.dispatchEvent(new Event('change'))

      expect(presetDescription?.textContent).toBe(
        PRESET_OPTIONS.find(({ id }) => id === 'S5')?.description,
      )

      alpha0Input!.value = '0.017'
      alpha0Input!.dispatchEvent(new Event('input'))
      tauInput!.value = '12.5'
      tauInput!.dispatchEvent(new Event('input'))
      nInput!.value = '7'
      nInput!.dispatchEvent(new Event('input'))

      expect(alpha0Readout?.textContent).toBe('0.0170')
      expect(tauReadout?.textContent).toBe('12.5')
      expect(nReadout?.textContent).toBe('7')
    } finally {
      await cleanup()
    }
  })
})

describe('phase 3 readouts and simplified view toggles', () => {
  it('renders ON fraction, time-to-quorum, and the simplified visual toggles', async () => {
    const { cleanup } = await bootApp()

    try {
      const onFractionReadout = document.querySelector<HTMLElement>('[data-metric="on-fraction"]')
      const timeToQuorumReadout = document.querySelector<HTMLElement>('[data-metric="time-to-quorum"]')
      const ahlToggle = document.querySelector<HTMLInputElement>('#show-ahl')
      const quorumToggle = document.querySelector<HTMLInputElement>('#show-quorum')
      const quenchBoundaryToggle = document.querySelector<HTMLInputElement>('#show-quench-boundary')
      const quorumInput = document.querySelector<HTMLInputElement>('#param-quorumFraction')
      const quorumReadout = document.querySelector<HTMLElement>('[data-readout-for="param-quorumFraction"]')
      const defaultParams = (await import('../simulation/params')).createDefaultParams()

      expect(onFractionReadout?.textContent).toBe('0.000')
      expect(timeToQuorumReadout?.textContent).toBe('—')
      expect(ahlToggle?.checked).toBe(true)
      expect(quorumToggle?.checked).toBe(true)
      expect(quenchBoundaryToggle?.checked).toBe(false)
      expect(quorumInput?.value).toBe(String(defaultParams.quorumFraction))
      expect(quorumReadout?.textContent).toBe('0.02')

      quorumInput!.value = '0.25'
      quorumInput!.dispatchEvent(new Event('input'))

      expect(quorumReadout?.textContent).toBe('0.25')
    } finally {
      await cleanup()
    }
  })
})
