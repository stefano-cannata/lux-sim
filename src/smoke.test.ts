import { describe, expect, it } from 'vitest'
import { createDefaultParams, GRID_SIZES } from './simulation/params'
import { bootApp } from './test/app-harness'
import { SPEED_TIERS } from './app/speed'

function mustQuery<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector)

  if (!element) {
    throw new Error(`Missing element: ${selector}`)
  }

  return element
}

describe('app smoke test', () => {
  it('boots the app shell with default controls and readouts', async () => {
    const { app, cleanup } = await bootApp()

    try {
      const defaultParams = createDefaultParams()
      const speedInput = mustQuery<HTMLInputElement>(app, '#param-speed')
      const deltaInput = mustQuery<HTMLInputElement>(app, '#param-delta')
      const thetaInput = mustQuery<HTMLInputElement>(app, '#param-theta')
      const alpha1Input = mustQuery<HTMLInputElement>(app, '#param-alpha1')
      const alpha0Input = mustQuery<HTMLInputElement>(app, '#param-alpha0')
      const brushRadiusInput = mustQuery<HTMLInputElement>(app, '#brush-radius')
      const bPaintInput = mustQuery<HTMLInputElement>(app, '#param-BPaint')
      const ePaintInput = mustQuery<HTMLInputElement>(app, '#param-EPaint')

      expect(app.querySelector('canvas')).not.toBeNull()
      expect(app.querySelector('[data-role="controls"]')).not.toBeNull()
      expect(app.querySelector('#architecture')).toBeNull()
      expect(app.querySelector('.runtime-metrics')).not.toBeNull()
      expect(app.querySelectorAll('.runtime-metric')).toHaveLength(3)
      expect(app.querySelector('[data-readout-for="param-speed"]')?.classList.contains('control-readout')).toBe(true)
      expect(app.querySelector('[data-metric="fps"]')?.classList.contains('runtime-metric-value')).toBe(true)
      expect(
        Array.from(app.querySelectorAll<HTMLSelectElement>('#grid-size option')).map((option) => option.value),
      ).toEqual(GRID_SIZES.map(String))
      expect(SPEED_TIERS.slice(0, 4)).toEqual([5, 10, 20, 30])
      expect(speedInput.min).toBe('1')
      expect(speedInput.max).toBe(String(SPEED_TIERS.length))
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-readout-for="param-speed"]')?.textContent).toBe(
        '60 steps/s | 6 tu/s',
      )
      expect(deltaInput.value).toBe(String(defaultParams.delta))
      expect(thetaInput.value).toBe(String(defaultParams.theta))
      expect(alpha1Input.value).toBe(String(defaultParams.alpha1))
      expect(alpha0Input.value).toBe(String(defaultParams.alpha0))
      expect(app.querySelector('[data-readout-for="param-alpha0"]')?.textContent).toBe('0.0045')
      for (const slider of app.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
        expect(slider.validity.stepMismatch, slider.id).toBe(false)
      }
      expect(app.querySelector('[data-metric="field-size"]')?.textContent).toBe('128 × 128 cells')
      expect(bPaintInput.value).toBe(defaultParams.BPaint.toFixed(1))
      expect(ePaintInput.value).toBe(defaultParams.EPaint.toFixed(1))
      expect(app.querySelector('[data-readout-for="param-D"]')?.textContent).toBe(String(defaultParams.D))
      expect(app.querySelector('[data-readout-for="param-delta"]')?.textContent).toBe(String(defaultParams.delta))
      expect(app.querySelector('[data-readout-for="param-theta"]')?.textContent).toBe(String(defaultParams.theta))
      expect(app.querySelector('[data-readout-for="param-alpha1"]')?.textContent).toBe(String(defaultParams.alpha1))
      expect(app.querySelector('[data-readout-for="brush-radius"]')?.textContent).toBe(brushRadiusInput.value)
      expect(app.querySelector('[data-readout-for="param-BPaint"]')?.textContent).toBe(
        defaultParams.BPaint.toFixed(1),
      )
      expect(app.querySelector('[data-readout-for="param-EPaint"]')?.textContent).toBe(
        defaultParams.EPaint.toFixed(1),
      )
    } finally {
      await cleanup()
    }
  })

  it('runs and pauses the playback loop', async () => {
    const harness = await bootApp()
    const { app, cleanup, runFrame } = harness

    try {
      mustQuery<HTMLButtonElement>(app, '#play').click()
      expect(harness.pendingFrames).toBe(1)

      runFrame(1000)
      runFrame(1250)
      runFrame(1500)

      expect(Number(app.querySelector('[data-metric="fps"]')?.textContent ?? '0')).toBeGreaterThan(0)
      expect(Number(app.querySelector('[data-metric="target-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)
      expect(Number(app.querySelector('[data-metric="actual-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)

      const frozenFps = app.querySelector('[data-metric="fps"]')?.textContent
      const frozenTargetSps = app.querySelector('[data-metric="target-sps"]')?.textContent
      const frozenActualSps = app.querySelector('[data-metric="actual-sps"]')?.textContent

      mustQuery<HTMLButtonElement>(app, '#pause').click()
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe(frozenFps)
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe(frozenTargetSps)
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe(frozenActualSps)

      mustQuery<HTMLInputElement>(app, '#show-ahl').dispatchEvent(new Event('change'))
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe(frozenFps)
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe(frozenTargetSps)
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe(frozenActualSps)
    } finally {
      await cleanup()
    }
  })

  it('resets metrics when grid size or preset changes', async () => {
    const { app, cleanup, runFrame } = await bootApp()

    try {
      const playButton = mustQuery<HTMLButtonElement>(app, '#play')
      const gridSizeSelect = mustQuery<HTMLSelectElement>(app, '#grid-size')
      const presetSelect = mustQuery<HTMLSelectElement>(app, '#preset')

      playButton.click()
      runFrame(1000)
      runFrame(1250)
      runFrame(1500)
      expect(Number(app.querySelector('[data-metric="actual-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)

      const nextGridSizeOption = Array.from(gridSizeSelect.options).find((option) => option.value !== gridSizeSelect.value)
      expect(nextGridSizeOption).toBeDefined()
      gridSizeSelect.value = nextGridSizeOption?.value ?? gridSizeSelect.value
      gridSizeSelect.dispatchEvent(new Event('change'))
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')

      playButton.click()
      runFrame(3000)
      runFrame(3250)
      runFrame(3500)
      expect(Number(app.querySelector('[data-metric="actual-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)

      const nextPresetOption = Array.from(presetSelect.options).find((option) => option.value !== presetSelect.value)
      expect(nextPresetOption).toBeDefined()
      presetSelect.value = nextPresetOption?.value ?? presetSelect.value
      presetSelect.dispatchEvent(new Event('change'))
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
    } finally {
      await cleanup()
    }
  })

  it('supports slow playback rates', async () => {
    const harness = await bootApp()
    const { app, cleanup, runFrame } = harness

    try {
      const playButton = mustQuery<HTMLButtonElement>(app, '#play')
      const speedInput = mustQuery<HTMLInputElement>(app, '#param-speed')

      speedInput.value = '1'
      speedInput.dispatchEvent(new Event('input'))
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-readout-for="param-speed"]')?.textContent).toBe(
        '5 steps/s | 0.5 tu/s',
      )

      playButton.click()
      expect(harness.pendingFrames).toBe(1)
      runFrame(4000)
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('5')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
      runFrame(4250)
      expect(Number(app.querySelector('[data-metric="fps"]')?.textContent ?? '0')).toBeGreaterThan(0)
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('5')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
      runFrame(4500)
      expect(Number(app.querySelector('[data-metric="fps"]')?.textContent ?? '0')).toBeGreaterThan(0)
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('5')
      expect(Number(app.querySelector('[data-metric="actual-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)
    } finally {
      await cleanup()
    }
  })

  it('clears runtime metrics on reset', async () => {
    const { app, cleanup, runFrame } = await bootApp()

    try {
      mustQuery<HTMLButtonElement>(app, '#play').click()
      runFrame(1000)
      runFrame(1250)
      runFrame(1500)
      expect(Number(app.querySelector('[data-metric="actual-sps"]')?.textContent ?? '0')).toBeGreaterThan(0)

      mustQuery<HTMLButtonElement>(app, '#reset').click()
      expect(app.querySelector('[data-metric="fps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="target-sps"]')?.textContent).toBe('0')
      expect(app.querySelector('[data-metric="actual-sps"]')?.textContent).toBe('0')
    } finally {
      await cleanup()
    }
  })
})
