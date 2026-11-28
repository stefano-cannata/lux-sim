export type SeriesBuffer = {
  x: number[]
  y: number[]
  push: (xValue: number, yValue: number) => void
  clear: () => void
}

export function createSeriesBuffer(cap: number): SeriesBuffer {
  return {
    x: [],
    y: [],
    push(xValue: number, yValue: number) {
      // Paused edits revise the sample at the same model time. uPlot expects
      // increasing x values, so do not append duplicate timestamps.
      if (this.x.length > 0 && this.x[this.x.length - 1] === xValue) {
        this.y[this.y.length - 1] = yValue
        return
      }

      this.x.push(xValue)
      this.y.push(yValue)

      if (this.x.length > cap) {
        this.x.shift()
      }

      if (this.y.length > cap) {
        this.y.shift()
      }
    },
    clear() {
      this.x.length = 0
      this.y.length = 0
    },
  }
}
