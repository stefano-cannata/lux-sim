import { vi } from 'vitest'
import type { GridState } from '../types/state'
import { installAnimationHarness } from './animation-harness'

export type BootedApp = {
  app: HTMLDivElement
  readonly pendingFrames: number
  readonly grid: GridState
  chartUpdates: number[][][]
  runFrame: (timestamp: number) => void
  setHidden: (hidden: boolean) => void
  cleanup: () => Promise<void>
}

export async function bootApp(start?: () => Promise<void>): Promise<BootedApp> {
  vi.resetModules()
  document.body.innerHTML = '<div id="app"></div>'

  let clock = 1000
  let hidden = false
  const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  const originalPath2D = globalThis.Path2D

  class MockPath2D {
    constructor() {
      return new Proxy(
        {},
        {
          get: () => () => {},
        },
      )
    }
  }

  globalThis.Path2D = MockPath2D as unknown as typeof Path2D

  const mockContext = new Proxy(
    {
      canvas: document.createElement('canvas'),
      createImageData(width: number, height: number) {
        return {
          data: new Uint8ClampedArray(width * height * 4),
          width,
          height,
        }
      },
      measureText() {
        return { width: 0 }
      },
    },
    {
      get(target, property, receiver) {
        if (property in target) {
          return Reflect.get(target, property, receiver)
        }

        return () => {}
      },
    },
  ) as unknown as CanvasRenderingContext2D

  const performanceNowSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock)
  const getContextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((contextId: string) => {
      return contextId === '2d' ? mockContext : null
    }) as typeof HTMLCanvasElement.prototype.getContext)
  const animation = installAnimationHarness((timestamp) => { clock = timestamp })
  const gridModule = await import('../simulation/grid')
  const gridSpy = vi.spyOn(gridModule, 'createEmptyGrid')
  const chartsModule = await import('../ui/charts')
  const createCharts = chartsModule.createCharts
  const chartUpdates: number[][][] = []
  const chartsSpy = vi.spyOn(chartsModule, 'createCharts').mockImplementation((container) => {
    const charts = createCharts(container)
    return {
      ...charts,
      update(x, y) {
        chartUpdates.push([[...x], [...y]])
        charts.update(x, y)
      },
    }
  })

  if (start) await start()
  else await import('../main')
  const app = document.querySelector<HTMLDivElement>('#app')

  if (!app) {
    throw new Error('Expected #app after boot')
  }

  return {
    app,
    get pendingFrames() { return animation.pendingFrames },
    get grid() { return gridSpy.mock.results.at(-1)!.value as GridState },
    chartUpdates,
    runFrame: animation.runFrame,
    setHidden(value) {
      hidden = value
      document.dispatchEvent(new Event('visibilitychange'))
    },
    async cleanup() {
      window.dispatchEvent(new Event('beforeunload'))
      await new Promise((resolve) => setTimeout(resolve, 0))
      performanceNowSpy.mockRestore()
      getContextSpy.mockRestore()
      animation.restore()
      hiddenSpy.mockRestore()
      gridSpy.mockRestore()
      chartsSpy.mockRestore()

      if (originalPath2D) {
        globalThis.Path2D = originalPath2D
      } else {
        delete (globalThis as { Path2D?: typeof Path2D }).Path2D
      }

      document.body.innerHTML = ''
    },
  }
}
