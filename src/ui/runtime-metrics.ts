const ROLLING_WINDOW_MS = 1000

type SnapshotOptions = {
  targetSps: number
}

type StepSample = {
  timestamp: number
  steps: number
}

function measureRate(samples: number[]): number {
  if (samples.length < 2) {
    return 0
  }

  const spanMs = samples[samples.length - 1] - samples[0]

  if (spanMs <= 0) {
    return 0
  }

  return Math.round(((samples.length - 1) * 1000) / spanMs)
}

function measureStepRate(samples: StepSample[]): number {
  if (samples.length < 2) {
    return 0
  }

  const spanMs = samples[samples.length - 1].timestamp - samples[0].timestamp

  if (spanMs <= 0) {
    return 0
  }

  const totalSteps = samples
    .slice(1)
    .reduce((sum, sample) => sum + sample.steps, 0)

  return Math.round((totalSteps * 1000) / spanMs)
}

export function createRuntimeMetrics(now: () => number) {
  let renderTimestamps: number[] = []
  let stepSamples: StepSample[] = []

  const recordRender = (timestamp = now()) => {
    renderTimestamps.push(timestamp)
  }

  const recordSteps = (steps: number, timestamp = now()) => {
    stepSamples.push({ timestamp, steps })
  }

  const reset = () => {
    renderTimestamps = []
    stepSamples = []
  }

  const snapshot = (options: SnapshotOptions) => {
    const cutoff = now() - ROLLING_WINDOW_MS
    renderTimestamps = renderTimestamps
      .filter((timestamp) => timestamp >= cutoff)
      .sort((left, right) => left - right)
    stepSamples = stepSamples
      .filter((sample) => sample.timestamp >= cutoff)
      .sort((left, right) => left.timestamp - right.timestamp)

    const fps = measureRate(renderTimestamps)
    const actualSps = measureStepRate(stepSamples)
    const targetSps = options.targetSps

    return {
      fps,
      targetSps,
      actualSps,
    }
  }

  return {
    recordRender,
    recordSteps,
    reset,
    snapshot,
  }
}
