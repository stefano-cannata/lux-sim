import { describe, expect, it, vi } from 'vitest'

describe('createCharts', () => {
  it('uses the relabeled series names', async () => {
    vi.resetModules()

    const instances: Array<{
      options: { series: Array<{ label: string }> }
      setData: ReturnType<typeof vi.fn>
      destroy: ReturnType<typeof vi.fn>
    }> = []

    const UPlotMock = vi.fn().mockImplementation((options: { series: Array<{ label: string }> }) => {
      const instance = {
        options,
        setData: vi.fn(),
        destroy: vi.fn(),
      }

      instances.push(instance)

      return instance
    })

    vi.doMock('uplot', () => ({ default: UPlotMock }))

    const { createCharts } = await import('./charts')

    const chartA = document.createElement('div') as HTMLDivElement
    const charts = createCharts(chartA)

    expect(UPlotMock).toHaveBeenCalledTimes(1)
    expect(instances[0]?.options.series[0]?.label).toBe('Model time (tu)')
    expect(instances[0]?.options.series[1]?.label).toBe('Biomass ON Fraction')

    charts.destroy()
    expect(instances[0]?.destroy).toHaveBeenCalledTimes(1)
  })
})
