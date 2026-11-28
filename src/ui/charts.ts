function ensureMatchMedia(): void {
  if (typeof globalThis.matchMedia === 'function') {
    return
  }

  globalThis.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false
    },
  })) as typeof globalThis.matchMedia
}

ensureMatchMedia()

const { default: uPlot } = await import('uplot')

export function createCharts(containerA: HTMLDivElement) {
  const fontOpts = '11px Inter, system-ui, sans-serif'
  const gridOpts = { stroke: 'rgba(255, 255, 255, 0.1)', width: 1 }
  const axisColor = '#a1a1aa'
  const axisOpts = {
    stroke: axisColor,
    grid: gridOpts,
    ticks: { stroke: 'rgba(255, 255, 255, 0.1)' },
    font: fontOpts,
  }

  const chartActive = new uPlot(
    {
      width: 320,
      height: 160,
      scales: { x: { time: false } },
      axes: [axisOpts, axisOpts],
      series: [
        {
          label: 'Model time (tu)',
          value: (u, v) => {
            if (v != null) return `${v.toFixed(1)} tu`
            const data = u.data[0] as number[]
            return data && data.length > 0 ? `${data[data.length - 1].toFixed(1)} tu` : '--'
          },
        },
        {
          label: 'Biomass ON Fraction',
          stroke: '#22c55e',
          width: 2,
          fill: 'rgba(34, 197, 94, 0.15)',
          value: (u, v) => {
            if (v != null) return v.toFixed(4)
            const data = u.data[1] as number[]
            return data && data.length > 0 ? data[data.length - 1].toFixed(4) : '--'
          },
        },
      ],
    },
    [[], []],
    containerA,
  )

  return {
    update(activeX: number[], activeY: number[]) {
      chartActive.setData([activeX, activeY])
    },
    destroy() {
      chartActive.destroy()
    },
  }
}
