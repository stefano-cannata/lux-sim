import { describe, expect, it } from 'vitest'
import { bootApp } from './test/app-harness'

function input(app: HTMLElement, id: string, value: string, event = 'input'): void {
  const control = app.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!
  control.value = value
  control.dispatchEvent(new Event(event))
}

function click(app: HTMLElement, id: string): void {
  app.querySelector<HTMLButtonElement>(`#${id}`)!.click()
}

function metric(app: HTMLElement, name: string): string | null {
  return app.querySelector(`[data-metric="${name}"]`)!.textContent
}

function paint(app: HTMLElement, x: number, y: number): void {
  const event = new Event('pointerdown')
  Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y } })
  // jsdom does not dispatch the onpointerdown property; exercise the installed
  // handler with the same offset coordinates used by a browser PointerEvent.
  const canvas = app.querySelector('canvas')!
  canvas.onpointerdown!.call(canvas, event as PointerEvent)
}

function pointer(app: HTMLElement, type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, buttons: number): void {
  const event = new Event(type)
  Object.defineProperties(event, { offsetX: { value: x }, offsetY: { value: y }, buttons: { value: buttons }, pointerId: { value: 1 } })
  const canvas = app.querySelector('canvas')! as unknown as Record<string, (event: PointerEvent) => void>
  canvas[`on${type}`].call(canvas, event as PointerEvent)
}

describe('app observations and lifecycle', () => {
  it('paints along a drag, with no gaps, and stops when the button is released', async () => {
    const harness = await bootApp()
    const { app, grid } = harness
    try {
      const at = (x: number, y: number) => grid.B[y * grid.size + x]
      grid.B.fill(0)
      // Canvas offsets map 1:1 to cells while the canvas is as wide as the grid.
      const scale = grid.size / (app.querySelector('canvas')!.width || grid.size)
      const px = (cell: number) => cell / scale
      pointer(app, 'pointerdown', px(10), px(20), 1)
      pointer(app, 'pointermove', px(60), px(20), 1)
      for (let x = 10; x <= 60; x += 1) expect(at(x, 20)).toBeGreaterThan(0)
      pointer(app, 'pointerup', px(60), px(20), 0)
      pointer(app, 'pointermove', px(60), px(50), 0)
      expect(at(60, 50)).toBe(0)
      // A move with the button held but no stroke started (e.g. pressed outside) paints nothing.
      pointer(app, 'pointermove', px(30), px(50), 1)
      expect(at(30, 50)).toBe(0)
    } finally {
      await harness.cleanup()
    }
  })

  it.each(['reset', 'preset', 'grid-size'])('replaces chart history immediately on %s', async (action) => {
    const harness = await bootApp()
    const { app, runFrame, chartUpdates } = harness
    try {
      click(app, 'play')
      runFrame(1000)
      runFrame(1200)
      expect(chartUpdates.at(-1)![0].at(-1)).toBeGreaterThan(0)
      const count = chartUpdates.length
      if (action === 'reset') click(app, action)
      else input(app, action, action === 'preset' ? 'S2' : '64', 'change')
      expect(chartUpdates.length).toBe(count + 1)
      expect(chartUpdates.at(-1)).toEqual([[0], [0]])
      expect(metric(app, 'clock')).toBe('0.0 tu')
      expect(metric(app, 'on-fraction')).toBe('0.000')
      expect(harness.pendingFrames).toBe(0)
    } finally {
      await harness.cleanup()
    }
  })

  it('manual Step pauses playback and advances exactly one step at any speed', async () => {
    const harness = await bootApp()
    const { app, runFrame, chartUpdates } = harness
    try {
      input(app, 'param-speed', '8')
      click(app, 'play')
      click(app, 'step')
      expect(metric(app, 'clock')).toBe('0.1 tu')
      expect(harness.pendingFrames).toBe(0)
      expect(chartUpdates.at(-1)![0].at(-1)).toBeCloseTo(0.1)
      click(app, 'step')
      expect(metric(app, 'clock')).toBe('0.2 tu')
      expect(chartUpdates.at(-1)![0].at(-1)).toBeCloseTo(0.2)
      runFrame(2000)
      expect(metric(app, 'clock')).toBe('0.2 tu')
      expect(metric(app, 'actual-sps')).toBe('0')
    } finally {
      await harness.cleanup()
    }
  })

  it('observes painting immediately without advancing A, Q or model time', async () => {
    const harness = await bootApp()
    const { app, grid, chartUpdates } = harness
    try {
      // A paused scene with one active colony and inactive empty surroundings.
      grid.Q.set(grid.B)
      click(app, 'step')
      expect(metric(app, 'on-fraction')).toBe('1.000')
      const beforeA = grid.A.slice()
      const beforeQ = grid.Q.slice()
      const time = metric(app, 'clock')
      const count = chartUpdates.length
      paint(app, 8, 8)
      expect(grid.B[8 * grid.size + 8]).toBe(1)
      expect(Number(metric(app, 'on-fraction'))).toBeLessThan(1)
      expect(chartUpdates).toHaveLength(count + 1)
      const [x, y] = chartUpdates.at(-1)!
      expect(y.at(-1)).toBeLessThan(1)
      expect(new Set(x).size).toBe(x.length)
      input(app, 'brush-mode', 'erase', 'change')
      paint(app, 8, 8)
      expect(metric(app, 'on-fraction')).toBe('1.000')
      expect(chartUpdates.at(-1)![1].at(-1)).toBe(1)
      input(app, 'brush-layer', 'E', 'change')
      input(app, 'brush-mode', 'paint', 'change')
      paint(app, 64, 64)
      expect(grid.E[64 * grid.size + 64]).toBeGreaterThan(0)
      expect(metric(app, 'on-fraction')).toBe('1.000')
      expect(metric(app, 'clock')).toBe(time)
      expect(grid.A).toEqual(beforeA)
      expect(grid.Q).toEqual(beforeQ)
    } finally {
      await harness.cleanup()
    }
  })

  it('re-arms quorum at the current state when its threshold changes', async () => {
    const harness = await bootApp()
    const { app, grid } = harness
    try {
      // Two occupied cells, one ON. No evolution is needed for threshold edits.
      grid.B.fill(0)
      grid.Q.fill(0)
      grid.B[0] = 1
      grid.B[1] = 1
      grid.Q[0] = 1
      input(app, 'param-quorumFraction', '0.1')
      expect(metric(app, 'on-fraction')).toBe('0.500')
      expect(metric(app, 'time-to-quorum')).toBe('0.0 tu')
      // Paint inactive cells, preserving the historical crossing until re-armed.
      click(app, 'step')
      paint(app, 64, 64)
      expect(metric(app, 'time-to-quorum')).toBe('0.0 tu')
      input(app, 'param-quorumFraction', '0.5')
      expect(metric(app, 'time-to-quorum')).toBe('—')
      input(app, 'param-quorumFraction', '0.01')
      expect(metric(app, 'time-to-quorum')).toBe('0.1 tu')
      expect(metric(app, 'clock')).toBe('0.1 tu')
      click(app, 'reset')
      expect(metric(app, 'time-to-quorum')).toBe('—')
      expect(app.querySelector<HTMLInputElement>('#param-quorumFraction')!.value).toBe('0.01')
    } finally {
      await harness.cleanup()
    }
  })

  it('does not duplicate callbacks on pause/resume', async () => {
    const harness = await bootApp()
    const { app, runFrame } = harness
    try {
      click(app, 'play')
      click(app, 'play')
      expect(harness.pendingFrames).toBe(1)
      runFrame(1000)
      runFrame(1200)
      click(app, 'pause')
      expect(harness.pendingFrames).toBe(0)
      const time = metric(app, 'clock')
      runFrame(10000)
      expect(metric(app, 'clock')).toBe(time)
      click(app, 'play')
      expect(harness.pendingFrames).toBe(1)
      window.dispatchEvent(new Event('beforeunload'))
      expect(harness.pendingFrames).toBe(0)
    } finally {
      await harness.cleanup()
    }
  })

  it('drops excess playback work through the app path and keeps rendering', async () => {
    const harness = await bootApp()
    const { app, runFrame } = harness
    try {
      input(app, 'param-speed', '8') // 240 steps/s
      click(app, 'play')
      runFrame(0)
      runFrame(1000)
      expect(metric(app, 'clock')).toBe('0.8 tu')
      expect(metric(app, 'target-sps')).toBe('240')
      runFrame(1001)
      expect(metric(app, 'clock')).toBe('0.8 tu')
      runFrame(1020)
      expect(metric(app, 'clock')).toBe('1.2 tu')
      expect(harness.pendingFrames).toBe(1)
    } finally {
      await harness.cleanup()
    }
  })

  it('pauses when hidden and requires explicit resume', async () => {
    const harness = await bootApp()
    const { app, runFrame, setHidden } = harness
    try {
      click(app, 'play')
      runFrame(1000)
      runFrame(1200)
      const time = metric(app, 'clock')
      setHidden(true)
      expect(harness.pendingFrames).toBe(0)
      click(app, 'play')
      expect(harness.pendingFrames).toBe(0)
      setHidden(false)
      runFrame(60000)
      expect(metric(app, 'clock')).toBe(time)
      expect(harness.pendingFrames).toBe(0)
      click(app, 'play')
      expect(harness.pendingFrames).toBe(1)
      runFrame(60016)
      expect(metric(app, 'clock')).toBe(time)
    } finally {
      await harness.cleanup()
    }
  })
})
